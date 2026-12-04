/**
 * The rules engine: a pure reducer over (GameState, SubmittedMove).
 *
 * Contract:
 *  - Never mutates its input. Callers may rely on the old state being intact.
 *  - Returns a discriminated result rather than throwing on illegal moves,
 *    because an illegal move is a normal event on a network (stale client,
 *    double tap, race) and not a server error.
 *  - Fully deterministic. Randomness only via state.rngState.
 *
 * This is the ONLY place game rules live. The client's optimistic `predict`
 * must never re-implement a rule; it may only call into helpers here.
 */
import type {
  CardId,
  Debt,
  GameState,
  GroupKey,
  LogEntry,
  PendingEffect,
  PlayerId,
  PlayerState,
  PropertyStack,
} from './types'
import type { Move, SubmittedMove } from './moves'
import { PLAY_CONSUMING } from './moves'
import {
  DRAW_PER_TURN,
  DRAW_WHEN_EMPTY,
  GROUPS,
  HAND_LIMIT,
  PLAYS_PER_TURN,
  SETS_TO_WIN,
  getCard,
} from './deck'
import { GROUP_THEME } from './theme'
import { ACTION_LABELS } from './cardText'
import {
  bankTotal,
  completedSetCount,
  currentPlayerId,
  findStack,
  getPlayer,
  isSetComplete,
  payableTotal,
  rentFor,
} from './state'
import { shuffle } from './rng'

export type MoveErrorCode =
  | 'GAME_OVER'
  | 'NOT_YOUR_TURN'
  | 'AWAITING_RESPONSE'
  | 'MUST_DRAW_FIRST'
  | 'ALREADY_DREW'
  | 'NO_PLAYS_LEFT'
  | 'CARD_NOT_IN_HAND'
  | 'ILLEGAL_MOVE'
  | 'NO_SUCH_TARGET'

export interface MoveError {
  code: MoveErrorCode
  message: string
}

export type MoveResult =
  | { ok: true; state: GameState }
  | { ok: false; error: MoveError }

const fail = (code: MoveErrorCode, message: string): MoveResult => ({ ok: false, error: { code, message } })

/** Deep copy of a state that is guaranteed JSON-shaped. */
function clone(state: GameState): GameState {
  return structuredClone(state)
}

function log(state: GameState, actor: PlayerId | null, message: string): void {
  const entry: LogEntry = { seq: state.logSeq++, actor, message }
  state.log.push(entry)
  // Keep the log bounded; the UI only ever shows the recent tail.
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200)
}

const nameOf = (state: GameState, id: PlayerId): string =>
  state.players.find((p) => p.id === id)?.name ?? 'someone'

const label = (id: CardId): string => {
  const c = getCard(id)
  switch (c.kind) {
    case 'money':
      return `$${c.bankValue}M`
    case 'property':
      return c.name
    case 'wild':
      return c.isMultiWild ? 'a multi-colour wild' : `a ${c.groups.map((g) => GROUP_THEME[g].label).join('/')} wild`
    case 'rent':
      return c.isWildRent ? 'Wild Rent' : `${c.groups.map((g) => GROUP_THEME[g].label).join('/')} Rent`
    case 'action':
      return ACTION_LABELS[c.action]
  }
}


// ---------------------------------------------------------------------------
// Card movement primitives
// ---------------------------------------------------------------------------

function removeFromHand(player: PlayerState, card: CardId): boolean {
  const i = player.hand.indexOf(card)
  if (i === -1) return false
  player.hand.splice(i, 1)
  return true
}

/** Remove a card from a player's bank or board. Returns false if not found. */
function removeFromTable(player: PlayerState, card: CardId): boolean {
  const bi = player.bank.indexOf(card)
  if (bi !== -1) {
    player.bank.splice(bi, 1)
    return true
  }
  for (const stack of player.board) {
    const ci = stack.cards.indexOf(card)
    if (ci !== -1) {
      stack.cards.splice(ci, 1)
      return true
    }
    if (stack.house === card) {
      stack.house = null
      return true
    }
    if (stack.hotel === card) {
      stack.hotel = null
      return true
    }
  }
  return false
}

function ensureStack(player: PlayerState, group: GroupKey): PropertyStack {
  let stack = findStack(player, group)
  if (!stack) {
    stack = { group, cards: [], house: null, hotel: null }
    player.board.push(stack)
  }
  return stack
}

/** Drop stacks that have become completely empty, so the board stays tidy. */
function pruneBoard(player: PlayerState): void {
  player.board = player.board.filter((s) => s.cards.length > 0 || s.house || s.hotel)
}

/**
 * Give a card to a player as the result of a payment or steal.
 * Money and action cards go to the bank; property goes to the board. A wild
 * lands in its first legal group and the new owner can move it later for free.
 */
function giveCard(player: PlayerState, card: CardId): void {
  const c = getCard(card)
  if (c.kind === 'property') {
    ensureStack(player, c.group).cards.push(card)
  } else if (c.kind === 'wild') {
    const group = c.isMultiWild ? c.groups[0] : c.groups[0]
    ensureStack(player, group).cards.push(card)
  } else {
    player.bank.push(card)
  }
}

function drawCards(state: GameState, playerId: PlayerId, n: number): CardId[] {
  const player = getPlayer(state, playerId)
  const drawn: CardId[] = []
  for (let i = 0; i < n; i++) {
    if (state.drawPile.length === 0) {
      if (state.discardPile.length === 0) break // deck genuinely exhausted
      const [reshuffled, rng] = shuffle(state.discardPile, state.rngState)
      state.drawPile = reshuffled
      state.discardPile = []
      state.rngState = rng
      log(state, null, 'Discard pile reshuffled into a new deck.')
    }
    const card = state.drawPile.shift()!
    player.hand.push(card)
    drawn.push(card)
  }
  return drawn
}

// ---------------------------------------------------------------------------
// Win condition
// ---------------------------------------------------------------------------

function checkWin(state: GameState): void {
  for (const p of state.players) {
    if (completedSetCount(p) >= SETS_TO_WIN) {
      state.phase = 'finished'
      state.winner = p.id
      state.pending = null
      log(state, p.id, `${p.name} completed ${SETS_TO_WIN} sets and wins!`)
      return
    }
  }
}

// ---------------------------------------------------------------------------
// Just Say No plumbing
// ---------------------------------------------------------------------------

const holdsJustSayNo = (player: PlayerState): boolean =>
  player.hand.some((id) => {
    const c = getCard(id)
    return c.kind === 'action' && c.action === 'justSayNo'
  })

function effectVictim(effect: PendingEffect): PlayerId {
  switch (effect.kind) {
    case 'charge':
      return effect.from
    case 'stealProperty':
    case 'stealSet':
      return effect.from
    case 'swapProperty':
      return effect.b
  }
}

/**
 * Declare a property-affecting effect. If the victim holds a Just Say No we stop
 * and wait for them; otherwise the effect lands immediately, so play never
 * pauses for a decision the victim cannot make.
 */
function declareEffect(state: GameState, effect: PendingEffect): void {
  const victim = getPlayer(state, effectVictim(effect))
  if (holdsJustSayNo(victim)) {
    state.pending = {
      type: 'justSayNo',
      id: `jsn-${state.version}-${state.logSeq}`,
      deadline: null,
      effect,
      respondent: victim.id,
      chain: [],
    }
    return
  }
  applyEffect(state, effect)
}

function applyEffect(state: GameState, effect: PendingEffect): void {
  switch (effect.kind) {
    case 'charge': {
      openDebts(state, [{ debtor: effect.from, creditor: effect.to, amount: effect.amount }], effect.sourceCard)
      break
    }
    case 'stealProperty': {
      const from = getPlayer(state, effect.from)
      const to = getPlayer(state, effect.to)
      if (removeFromTable(from, effect.card)) {
        pruneBoard(from)
        giveCard(to, effect.card)
        log(state, effect.to, `${nameOf(state, effect.to)} took ${label(effect.card)} from ${from.name}.`)
      }
      break
    }
    case 'stealSet': {
      const from = getPlayer(state, effect.from)
      const to = getPlayer(state, effect.to)
      const idx = from.board.findIndex((s) => s.group === effect.group)
      if (idx !== -1) {
        const [stack] = from.board.splice(idx, 1)
        const existing = findStack(to, effect.group)
        if (existing) {
          existing.cards.push(...stack.cards)
          existing.house = existing.house ?? stack.house
          existing.hotel = existing.hotel ?? stack.hotel
        } else {
          to.board.push(stack)
        }
        log(
          state,
          effect.to,
          `${nameOf(state, effect.to)} took ${from.name}'s complete ${GROUP_THEME[effect.group].label} set!`,
        )
      }
      break
    }
    case 'swapProperty': {
      const a = getPlayer(state, effect.a)
      const b = getPlayer(state, effect.b)
      if (removeFromTable(a, effect.give) && removeFromTable(b, effect.take)) {
        giveCard(b, effect.give)
        giveCard(a, effect.take)
        pruneBoard(a)
        pruneBoard(b)
        log(state, effect.a, `${a.name} swapped ${label(effect.give)} for ${b.name}'s ${label(effect.take)}.`)
      }
      break
    }
  }
  checkWin(state)
}

function openDebts(
  state: GameState,
  specs: Array<{ debtor: PlayerId; creditor: PlayerId; amount: number }>,
  sourceCard: CardId,
): void {
  const debts: Debt[] = specs
    .filter((s) => s.amount > 0)
    .map((s) => ({
      debtor: s.debtor,
      creditor: s.creditor,
      amount: s.amount,
      settled: false,
      offered: [],
      jsnChain: [],
      cancelled: false,
    }))
  if (debts.length === 0) return

  // A debtor with nothing to give owes nothing they can pay; settle immediately.
  for (const d of debts) {
    if (payableTotal(getPlayer(state, d.debtor)) === 0) {
      d.settled = true
      log(state, d.debtor, `${nameOf(state, d.debtor)} has nothing to pay with.`)
    }
  }
  if (debts.every((d) => d.settled)) return

  state.pending = {
    type: 'payment',
    id: `pay-${state.version}-${state.logSeq}`,
    deadline: null,
    debts,
    sourceCard,
  }
}

// ---------------------------------------------------------------------------
// Main reducer
// ---------------------------------------------------------------------------

export function applyMove(prev: GameState, submitted: SubmittedMove): MoveResult {
  const { playerId, move } = submitted

  if (prev.phase === 'finished') return fail('GAME_OVER', 'The game is already over.')
  if (prev.phase !== 'playing') return fail('ILLEGAL_MOVE', 'The game has not started.')
  if (!prev.players.some((p) => p.id === playerId)) return fail('NO_SUCH_TARGET', 'Unknown player.')

  // While a response is outstanding, only response moves are accepted.
  if (prev.pending) {
    if (move.type !== 'pay' && move.type !== 'justSayNo' && move.type !== 'discard') {
      return fail('AWAITING_RESPONSE', 'The table is waiting on a response.')
    }
  } else if (move.type === 'pay' || move.type === 'justSayNo') {
    return fail('ILLEGAL_MOVE', 'Nothing to respond to.')
  }

  const state = clone(prev)
  const result = dispatch(state, playerId, move)
  if (!result.ok) return result

  state.version = prev.version + 1
  return { ok: true, state }
}

function dispatch(state: GameState, playerId: PlayerId, move: Move): MoveResult {
  switch (move.type) {
    case 'pay':
      return doPay(state, playerId, move.cards)
    case 'justSayNo':
      return doJustSayNo(state, playerId, move.card)
    case 'discard':
      return doDiscard(state, playerId, move.cards)
    default:
      return doTurnMove(state, playerId, move)
  }
}

function doTurnMove(state: GameState, playerId: PlayerId, move: Move): MoveResult {
  if (currentPlayerId(state) !== playerId) return fail('NOT_YOUR_TURN', 'It is not your turn.')
  const player = getPlayer(state, playerId)

  if (move.type === 'draw') {
    if (state.hasDrawn) return fail('ALREADY_DREW', 'You have already drawn this turn.')
    const n = player.hand.length === 0 ? DRAW_WHEN_EMPTY : DRAW_PER_TURN
    const drawn = drawCards(state, playerId, n)
    state.hasDrawn = true
    state.playsRemaining = PLAYS_PER_TURN
    log(state, playerId, `${player.name} drew ${drawn.length} card${drawn.length === 1 ? '' : 's'}.`)
    return { ok: true, state }
  }

  if (!state.hasDrawn) return fail('MUST_DRAW_FIRST', 'Draw your cards first.')

  if (move.type === 'endTurn') return doEndTurn(state, playerId)

  // moveWild is free and does not consume a play.
  if (move.type === 'moveWild') return doMoveWild(state, player, move.card, move.toGroup)

  if (PLAY_CONSUMING.has(move.type)) {
    const cost = move.type === 'rent' && move.doubleWith?.length ? 1 + move.doubleWith.length : 1
    if (state.playsRemaining < cost) {
      return fail('NO_PLAYS_LEFT', `That needs ${cost} play${cost === 1 ? '' : 's'} and you have ${state.playsRemaining}.`)
    }
  }

  const before = state.playsRemaining
  const res = playCard(state, player, move)
  if (!res.ok) return res
  if (PLAY_CONSUMING.has(move.type) && state.playsRemaining === before) {
    const cost = move.type === 'rent' && move.doubleWith?.length ? 1 + move.doubleWith.length : 1
    state.playsRemaining -= cost
  }
  checkWin(state)
  return { ok: true, state }
}

function playCard(state: GameState, player: PlayerState, move: Move): MoveResult {
  switch (move.type) {
    case 'bank': {
      const c = getCard(move.card)
      if (c.bankValue <= 0) return fail('ILLEGAL_MOVE', 'That card cannot be banked.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      player.bank.push(move.card)
      log(state, player.id, `${player.name} banked ${label(move.card)}.`)
      return { ok: true, state }
    }

    case 'playProperty': {
      const c = getCard(move.card)
      if (c.kind === 'property') {
        if (c.group !== move.group) return fail('ILLEGAL_MOVE', 'That card belongs to another group.')
      } else if (c.kind === 'wild') {
        if (!c.groups.includes(move.group)) return fail('ILLEGAL_MOVE', 'That wild cannot go there.')
        if (c.isMultiWild && !findStack(player, move.group)) {
          return fail('ILLEGAL_MOVE', 'A multi-colour wild must join a group you already hold.')
        }
      } else {
        return fail('ILLEGAL_MOVE', 'That is not a property card.')
      }
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      ensureStack(player, move.group).cards.push(move.card)
      log(state, player.id, `${player.name} played ${label(move.card)} into ${GROUP_THEME[move.group].label}.`)
      return { ok: true, state }
    }

    case 'playBuilding': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || (c.action !== 'house' && c.action !== 'hotel')) {
        return fail('ILLEGAL_MOVE', 'That is not a building.')
      }
      const stack = findStack(player, move.group)
      if (!stack || !isSetComplete(stack)) return fail('ILLEGAL_MOVE', 'Buildings need a completed set.')
      if (!GROUPS[move.group].buildable) return fail('ILLEGAL_MOVE', 'That group cannot be built on.')
      if (c.action === 'house' && stack.house) return fail('ILLEGAL_MOVE', 'That set already has a house.')
      if (c.action === 'hotel' && !stack.house) return fail('ILLEGAL_MOVE', 'A hotel needs a house first.')
      if (c.action === 'hotel' && stack.hotel) return fail('ILLEGAL_MOVE', 'That set already has a hotel.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      if (c.action === 'house') stack.house = move.card
      else stack.hotel = move.card
      log(
        state,
        player.id,
        `${player.name} memasang ${ACTION_LABELS[c.action]} di ${GROUP_THEME[move.group].label}.`,
      )
      return { ok: true, state }
    }

    case 'passGo': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'passGo') return fail('ILLEGAL_MOVE', 'That is not a Pass Go.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      const drawn = drawCards(state, player.id, 2)
      log(state, player.id, `${player.name} played Pass Go and drew ${drawn.length}.`)
      return { ok: true, state }
    }

    case 'birthday': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'birthday') return fail('ILLEGAL_MOVE', 'That is not a Birthday.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      log(state, player.id, `${player.name} played It's My Birthday — everyone owes $2M.`)
      openDebts(
        state,
        activeOpponents(state, player.id).map((o) => ({ debtor: o, creditor: player.id, amount: 2 })),
        move.card,
      )
      return { ok: true, state }
    }

    case 'debtCollector': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'debtCollector') return fail('ILLEGAL_MOVE', 'That is not a Debt Collector.')
      if (!isActiveOpponent(state, player.id, move.target)) return fail('NO_SUCH_TARGET', 'Pick another player.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      log(state, player.id, `${player.name} charged ${nameOf(state, move.target)} $5M.`)
      declareEffect(state, { kind: 'charge', from: move.target, to: player.id, amount: 5, sourceCard: move.card })
      return { ok: true, state }
    }

    case 'rent': {
      const c = getCard(move.card)
      if (c.kind !== 'rent') return fail('ILLEGAL_MOVE', 'That is not a Rent card.')
      if (!c.groups.includes(move.group)) return fail('ILLEGAL_MOVE', 'That Rent card does not cover that group.')
      const stack = findStack(player, move.group)
      if (!stack || stack.cards.length === 0) return fail('ILLEGAL_MOVE', 'You hold no property in that group.')

      let amount = rentFor(stack)
      const doubles = move.doubleWith ?? []
      for (const d of doubles) {
        const dc = getCard(d)
        if (dc.kind !== 'action' || dc.action !== 'doubleRent') return fail('ILLEGAL_MOVE', 'That is not a Double The Rent.')
        if (!player.hand.includes(d)) return fail('CARD_NOT_IN_HAND', 'You do not hold that Double The Rent.')
      }
      amount *= 2 ** doubles.length

      const targets = c.isWildRent
        ? move.target && isActiveOpponent(state, player.id, move.target)
          ? [move.target]
          : null
        : activeOpponents(state, player.id)
      if (!targets || targets.length === 0) return fail('NO_SUCH_TARGET', 'Pick a player to charge.')

      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      for (const d of doubles) {
        removeFromHand(player, d)
        state.discardPile.push(d)
      }
      const doubleNote = doubles.length ? ` (doubled ×${2 ** doubles.length})` : ''
      log(
        state,
        player.id,
        `${player.name} charged ${GROUP_THEME[move.group].label} rent of $${amount}M${doubleNote}.`,
      )
      openDebts(
        state,
        targets.map((t) => ({ debtor: t, creditor: player.id, amount })),
        move.card,
      )
      return { ok: true, state }
    }

    case 'slyDeal': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'slyDeal') return fail('ILLEGAL_MOVE', 'That is not a Sly Deal.')
      if (!isActiveOpponent(state, player.id, move.target)) return fail('NO_SUCH_TARGET', 'Pick another player.')
      const victim = getPlayer(state, move.target)
      const stack = victim.board.find((s) => s.cards.includes(move.targetCard))
      if (!stack) return fail('NO_SUCH_TARGET', 'They do not hold that property.')
      if (isSetComplete(stack)) return fail('ILLEGAL_MOVE', 'You cannot take from a completed set.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      log(state, player.id, `${player.name} played Sly Deal on ${victim.name}.`)
      declareEffect(state, {
        kind: 'stealProperty',
        from: move.target,
        to: player.id,
        card: move.targetCard,
        sourceCard: move.card,
      })
      return { ok: true, state }
    }

    case 'forcedDeal': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'forcedDeal') return fail('ILLEGAL_MOVE', 'That is not a Forced Deal.')
      if (!isActiveOpponent(state, player.id, move.target)) return fail('NO_SUCH_TARGET', 'Pick another player.')
      const victim = getPlayer(state, move.target)
      const theirs = victim.board.find((s) => s.cards.includes(move.targetCard))
      const mine = player.board.find((s) => s.cards.includes(move.ownCard))
      if (!theirs) return fail('NO_SUCH_TARGET', 'They do not hold that property.')
      if (!mine) return fail('ILLEGAL_MOVE', 'You do not hold that property.')
      if (isSetComplete(theirs)) return fail('ILLEGAL_MOVE', 'You cannot take from a completed set.')
      if (isSetComplete(mine)) return fail('ILLEGAL_MOVE', 'You cannot give from a completed set.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      log(state, player.id, `${player.name} played Forced Deal on ${victim.name}.`)
      declareEffect(state, {
        kind: 'swapProperty',
        a: player.id,
        b: move.target,
        give: move.ownCard,
        take: move.targetCard,
        sourceCard: move.card,
      })
      return { ok: true, state }
    }

    case 'dealBreaker': {
      const c = getCard(move.card)
      if (c.kind !== 'action' || c.action !== 'dealBreaker') return fail('ILLEGAL_MOVE', 'That is not a Deal Breaker.')
      if (!isActiveOpponent(state, player.id, move.target)) return fail('NO_SUCH_TARGET', 'Pick another player.')
      const victim = getPlayer(state, move.target)
      const stack = findStack(victim, move.group)
      if (!stack || !isSetComplete(stack)) return fail('ILLEGAL_MOVE', 'They have no completed set in that group.')
      if (!removeFromHand(player, move.card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
      state.discardPile.push(move.card)
      log(state, player.id, `${player.name} played Deal Breaker on ${victim.name}.`)
      declareEffect(state, {
        kind: 'stealSet',
        from: move.target,
        to: player.id,
        group: move.group,
        sourceCard: move.card,
      })
      return { ok: true, state }
    }

    default:
      return fail('ILLEGAL_MOVE', `Unsupported move: ${(move as Move).type}`)
  }
}

function doMoveWild(state: GameState, player: PlayerState, card: CardId, toGroup: GroupKey): MoveResult {
  const c = getCard(card)
  if (c.kind !== 'wild') return fail('ILLEGAL_MOVE', 'That is not a wild card.')
  if (!c.groups.includes(toGroup)) return fail('ILLEGAL_MOVE', 'That wild cannot go there.')
  const from = player.board.find((s) => s.cards.includes(card))
  if (!from) return fail('ILLEGAL_MOVE', 'That wild is not on your board.')
  if (isSetComplete(from)) return fail('ILLEGAL_MOVE', 'You cannot break up a completed set.')
  if (c.isMultiWild && !findStack(player, toGroup)) {
    return fail('ILLEGAL_MOVE', 'A multi-colour wild must join a group you already hold.')
  }
  from.cards.splice(from.cards.indexOf(card), 1)
  ensureStack(player, toGroup).cards.push(card)
  pruneBoard(player)
  log(state, player.id, `${player.name} moved ${label(card)} to ${GROUP_THEME[toGroup].label}.`)
  checkWin(state)
  return { ok: true, state }
}

function doEndTurn(state: GameState, playerId: PlayerId): MoveResult {
  const player = getPlayer(state, playerId)
  if (player.hand.length > HAND_LIMIT) {
    state.pending = {
      type: 'discard',
      id: `disc-${state.version}-${state.logSeq}`,
      deadline: null,
      player: playerId,
      count: player.hand.length - HAND_LIMIT,
    }
    return { ok: true, state }
  }
  advanceTurn(state)
  return { ok: true, state }
}

function advanceTurn(state: GameState): void {
  const active = state.players.filter((p) => !p.forfeited)
  if (active.length <= 1) {
    state.phase = 'finished'
    state.winner = active[0]?.id ?? null
    return
  }
  let guard = 0
  do {
    state.turnIndex = (state.turnIndex + 1) % state.order.length
    guard++
  } while (getPlayer(state, state.order[state.turnIndex]).forfeited && guard <= state.order.length)

  state.hasDrawn = false
  state.playsRemaining = 0
  state.pending = null
  log(state, null, `${nameOf(state, state.order[state.turnIndex])}'s turn.`)
}

function doDiscard(state: GameState, playerId: PlayerId, cards: CardId[]): MoveResult {
  const pending = state.pending
  if (!pending || pending.type !== 'discard') return fail('ILLEGAL_MOVE', 'Nothing to discard.')
  if (pending.player !== playerId) return fail('NOT_YOUR_TURN', 'Not your discard.')
  if (cards.length !== pending.count) {
    return fail('ILLEGAL_MOVE', `Discard exactly ${pending.count} card${pending.count === 1 ? '' : 's'}.`)
  }
  const player = getPlayer(state, playerId)
  if (new Set(cards).size !== cards.length) return fail('ILLEGAL_MOVE', 'Duplicate card in discard.')
  for (const card of cards) {
    if (!player.hand.includes(card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
  }
  for (const card of cards) {
    removeFromHand(player, card)
    state.discardPile.push(card)
  }
  log(state, playerId, `${player.name} discarded ${cards.length} card${cards.length === 1 ? '' : 's'}.`)
  advanceTurn(state)
  return { ok: true, state }
}

function doPay(state: GameState, playerId: PlayerId, cards: CardId[]): MoveResult {
  const pending = state.pending
  if (!pending || pending.type !== 'payment') return fail('ILLEGAL_MOVE', 'No debt outstanding.')
  const debt = pending.debts.find((d) => d.debtor === playerId && !d.settled)
  if (!debt) return fail('ILLEGAL_MOVE', 'You owe nothing right now.')
  if (debt.jsnChain.length % 2 === 1) return fail('AWAITING_RESPONSE', 'Your refusal is still being answered.')

  const debtor = getPlayer(state, playerId)
  if (new Set(cards).size !== cards.length) return fail('ILLEGAL_MOVE', 'Duplicate card in payment.')

  // Validate everything before moving anything, so a bad payment is a no-op.
  const probe = structuredClone(debtor)
  for (const card of cards) {
    if (!removeFromTable(probe, card)) return fail('ILLEGAL_MOVE', 'You cannot pay with that card.')
  }
  const offeredValue = cards.reduce((sum, id) => sum + getCard(id).bankValue, 0)
  const remainingAfter = payableTotal(probe)
  if (offeredValue < debt.amount && remainingAfter > 0) {
    return fail('ILLEGAL_MOVE', `That is $${offeredValue}M of $${debt.amount}M — pay in full or hand over everything.`)
  }

  const creditor = getPlayer(state, debt.creditor)
  for (const card of cards) {
    removeFromTable(debtor, card)
    giveCard(creditor, card)
  }
  pruneBoard(debtor)
  debt.offered = cards
  debt.settled = true
  log(
    state,
    playerId,
    `${debtor.name} paid ${creditor.name} $${offeredValue}M${cards.length ? ` (${cards.map(label).join(', ')})` : ''}.`,
  )

  settlePendingIfDone(state)
  checkWin(state)
  return { ok: true, state }
}

function settlePendingIfDone(state: GameState): void {
  const pending = state.pending
  if (!pending || pending.type !== 'payment') return
  if (pending.debts.every((d) => d.settled)) state.pending = null
}

function doJustSayNo(state: GameState, playerId: PlayerId, card: CardId | null): MoveResult {
  const pending = state.pending
  if (!pending) return fail('ILLEGAL_MOVE', 'Nothing to refuse.')

  if (card !== null) {
    const c = getCard(card)
    if (c.kind !== 'action' || c.action !== 'justSayNo') return fail('ILLEGAL_MOVE', 'That is not a Just Say No.')
    if (!getPlayer(state, playerId).hand.includes(card)) return fail('CARD_NOT_IN_HAND', 'You do not hold that card.')
  }

  if (pending.type === 'justSayNo') {
    if (pending.respondent !== playerId) return fail('NOT_YOUR_TURN', 'Not your response.')
    if (card === null) {
      // Chain ends. Odd length means the last word was a refusal.
      const cancelled = pending.chain.length % 2 === 1
      state.pending = null
      if (cancelled) log(state, playerId, `The action was cancelled by Just Say No.`)
      else applyEffect(state, pending.effect)
      return { ok: true, state }
    }
    removeFromHand(getPlayer(state, playerId), card)
    state.discardPile.push(card)
    pending.chain.push(card)
    log(state, playerId, `${nameOf(state, playerId)} played Just Say No.`)

    const attacker = effectAttacker(pending.effect)
    const nextResponder = pending.chain.length % 2 === 1 ? attacker : effectVictim(pending.effect)
    // If the next player cannot counter, resolve now rather than stalling.
    if (!holdsJustSayNo(getPlayer(state, nextResponder))) {
      const cancelled = pending.chain.length % 2 === 1
      state.pending = null
      if (cancelled) log(state, nextResponder, `${nameOf(state, nextResponder)} cannot counter — action cancelled.`)
      else applyEffect(state, pending.effect)
      return { ok: true, state }
    }
    pending.respondent = nextResponder
    return { ok: true, state }
  }

  if (pending.type === 'payment') {
    const debt =
      pending.debts.find((d) => !d.settled && d.debtor === playerId && d.jsnChain.length % 2 === 0) ??
      pending.debts.find((d) => !d.settled && d.creditor === playerId && d.jsnChain.length % 2 === 1)
    if (!debt) return fail('ILLEGAL_MOVE', 'Nothing for you to refuse.')

    if (card === null) {
      // Whoever declines ends this debt's chain.
      const cancelled = debt.jsnChain.length % 2 === 1
      if (cancelled) {
        debt.cancelled = true
        debt.settled = true
        log(state, playerId, `${nameOf(state, debt.debtor)}'s debt was cancelled by Just Say No.`)
        settlePendingIfDone(state)
      }
      return { ok: true, state }
    }

    removeFromHand(getPlayer(state, playerId), card)
    state.discardPile.push(card)
    debt.jsnChain.push(card)
    log(state, playerId, `${nameOf(state, playerId)} played Just Say No.`)

    const nextResponder = debt.jsnChain.length % 2 === 1 ? debt.creditor : debt.debtor
    if (!holdsJustSayNo(getPlayer(state, nextResponder))) {
      const cancelled = debt.jsnChain.length % 2 === 1
      if (cancelled) {
        debt.cancelled = true
        debt.settled = true
        log(state, nextResponder, `${nameOf(state, nextResponder)} cannot counter — debt cancelled.`)
        settlePendingIfDone(state)
      }
      return { ok: true, state }
    }
    return { ok: true, state }
  }

  return fail('ILLEGAL_MOVE', 'Nothing to refuse.')
}

function effectAttacker(effect: PendingEffect): PlayerId {
  switch (effect.kind) {
    case 'charge':
    case 'stealProperty':
    case 'stealSet':
      return effect.to
    case 'swapProperty':
      return effect.a
  }
}

const activeOpponents = (state: GameState, self: PlayerId): PlayerId[] =>
  state.players.filter((p) => p.id !== self && !p.forfeited).map((p) => p.id)

const isActiveOpponent = (state: GameState, self: PlayerId, target: PlayerId): boolean =>
  target !== self && state.players.some((p) => p.id === target && !p.forfeited)

/** Exported for the UI: what can this player legally do right now? */
export function legalMoveTypes(state: GameState, playerId: PlayerId): Move['type'][] {
  if (state.phase !== 'playing') return []
  if (state.pending) {
    const p = state.pending
    if (p.type === 'discard') return p.player === playerId ? ['discard'] : []
    if (p.type === 'justSayNo') return p.respondent === playerId ? ['justSayNo'] : []
    const owes = p.debts.some((d) => !d.settled && d.debtor === playerId)
    const canCounter = p.debts.some((d) => !d.settled && d.creditor === playerId && d.jsnChain.length % 2 === 1)
    const out: Move['type'][] = []
    if (owes) out.push('pay', 'justSayNo')
    if (canCounter) out.push('justSayNo')
    return out
  }
  if (currentPlayerId(state) !== playerId) return []
  if (!state.hasDrawn) return ['draw']
  const out: Move['type'][] = ['endTurn', 'moveWild']
  if (state.playsRemaining > 0) {
    out.push('bank', 'playProperty', 'playBuilding', 'passGo', 'birthday', 'debtCollector', 'rent', 'slyDeal', 'forcedDeal', 'dealBreaker')
  }
  return out
}

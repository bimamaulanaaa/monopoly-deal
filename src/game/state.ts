/**
 * Game state construction and pure read helpers.
 *
 * Everything here is side-effect free and safe to call on either side of the
 * network. Nothing in this file mutates its arguments.
 */
import type { CardId, GameState, GroupKey, PlayerId, PlayerState, PropertyStack } from './types'
import { GROUPS, STARTING_HAND, allCardIds, getCard, HOUSE_BONUS, HOTEL_BONUS } from './deck'
import { seedToState, shuffle } from './rng'

export interface NewPlayer {
  id: PlayerId
  name: string
}

export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 5

/**
 * Deal a fresh game. `seed` is the commit-and-reveal seed: the server publishes
 * its hash at start and the seed itself at the end, so the deal is verifiable.
 */
export function createGame(players: NewPlayer[], seed: string): GameState {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`Need ${MIN_PLAYERS}-${MAX_PLAYERS} players, got ${players.length}`)
  }
  const ids = new Set(players.map((p) => p.id))
  if (ids.size !== players.length) throw new Error('Duplicate player id')

  const [deck, rngState] = shuffle(allCardIds(), seedToState(seed))

  let cursor = 0
  const dealt: PlayerState[] = players.map((p) => {
    const hand = deck.slice(cursor, cursor + STARTING_HAND)
    cursor += STARTING_HAND
    return {
      id: p.id,
      name: p.name,
      hand,
      bank: [],
      board: [],
      connected: true,
      forfeited: false,
    }
  })

  return {
    version: 0,
    phase: 'playing',
    players: dealt,
    order: players.map((p) => p.id),
    turnIndex: 0,
    // The opening player still draws at the start of their turn.
    playsRemaining: 0,
    hasDrawn: false,
    drawPile: deck.slice(cursor),
    discardPile: [],
    pending: null,
    log: [],
    logSeq: 0,
    winner: null,
    rngState,
  }
}

// ---------------------------------------------------------------------------
// Read helpers
// ---------------------------------------------------------------------------

export function getPlayer(state: GameState, id: PlayerId): PlayerState {
  const p = state.players.find((x) => x.id === id)
  if (!p) throw new Error(`Unknown player: ${id}`)
  return p
}

export function currentPlayerId(state: GameState): PlayerId | null {
  if (state.phase !== 'playing') return null
  return state.order[state.turnIndex] ?? null
}

export function findStack(player: PlayerState, group: GroupKey): PropertyStack | undefined {
  return player.board.find((s) => s.group === group)
}

/** A stack is complete once it holds at least the group's set size. */
export function isSetComplete(stack: PropertyStack): boolean {
  return stack.cards.length >= GROUPS[stack.group].setSize
}

export function completedSetCount(player: PlayerState): number {
  return player.board.filter(isSetComplete).length
}

/**
 * Rent for a stack, including House/Hotel bonuses. Bonuses only apply to a
 * complete set, and only to groups that can be built on at all.
 */
export function rentFor(stack: PropertyStack): number {
  const def = GROUPS[stack.group]
  const held = Math.min(stack.cards.length, def.setSize)
  if (held === 0) return 0
  let rent = def.rent[held - 1]
  if (isSetComplete(stack) && def.buildable) {
    if (stack.house) rent += HOUSE_BONUS
    if (stack.hotel) rent += HOTEL_BONUS
  }
  return rent
}

/** Total face value a player can raise from their bank alone. */
export function bankTotal(player: PlayerState): number {
  return player.bank.reduce((sum, id) => sum + getCard(id).bankValue, 0)
}

/**
 * Everything a player could possibly hand over to settle a debt: bank plus
 * property on the board. Cards in hand are never payable.
 */
export function payableTotal(player: PlayerState): number {
  const board = player.board.reduce((sum, stack) => {
    const stackCards: CardId[] = [
      ...stack.cards,
      ...(stack.house ? [stack.house] : []),
      ...(stack.hotel ? [stack.hotel] : []),
    ]
    return sum + stackCards.reduce((s, id) => s + getCard(id).bankValue, 0)
  }, 0)
  return bankTotal(player) + board
}

/** Every card id currently on the table or in a hand, for invariant checks. */
export function allCardsInPlay(state: GameState): CardId[] {
  const out: CardId[] = [...state.drawPile, ...state.discardPile]
  for (const p of state.players) {
    out.push(...p.hand, ...p.bank)
    for (const s of p.board) {
      out.push(...s.cards)
      if (s.house) out.push(s.house)
      if (s.hotel) out.push(s.hotel)
    }
  }
  return out
}

/** Which groups this player has completed. */
export function completedGroups(player: PlayerState): GroupKey[] {
  return player.board.filter(isSetComplete).map((s) => s.group)
}


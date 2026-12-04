/**
 * A computer opponent.
 *
 * IT SEES WHAT A HUMAN SEES. The policy takes a redacted `PlayerView`, never
 * the authoritative `GameState`, so a bot cannot read your hand or the deck
 * order even by accident. That makes it fair by construction rather than by
 * discipline, and it means the same function could drive a remote player.
 *
 * The style is a greedy one-ply scorer: enumerate the legal moves, score each
 * by how much it advances a win or sets back the leader, take the best. It is
 * not a search — it does not model your reply — but it plays a recognisably
 * sensible game: it finishes sets, it charges rent when rent is worth charging,
 * it saves Just Say No for things that actually hurt, and it banks what it
 * cannot use.
 */
import type { CardId, GroupKey, PendingEffect, PlayerId } from './types'
import type { Move } from './moves'
import { GROUPS, SETS_TO_WIN, getCard } from './deck'
import { type PlayerView, type PublicPlayerView, payableCardsInView, stackInView } from './view'
import { legalGroupsForView } from './hints'

/** How hard the bot tries. Higher plays more aggressively against the leader. */
export type BotSkill = 'easy' | 'normal'

interface Scored {
  move: Move
  score: number
  /** Extra plays this move consumes beyond the usual one. */
  extraPlays?: number
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * The move this bot wants to make, or null when it has nothing to do and the
 * caller should end its turn.
 */
export function botMove(view: PlayerView, skill: BotSkill = 'normal'): Move | null {
  if (view.phase !== 'playing') return null

  // Responses come first: the table is blocked until they answer.
  if (view.pending) return respond(view)

  if (!view.isYourTurn) return null
  if (!view.hasDrawn) return { type: 'draw' }
  if (view.playsRemaining <= 0) return { type: 'endTurn' }

  const options = candidates(view, skill)
  if (options.length === 0) return { type: 'endTurn' }

  const best = options.reduce((a, b) => (b.score > a.score ? b : a))

  // A move worth less than banking the card is not worth a play; the bot would
  // rather keep its options than make a token move.
  if (best.score <= 0) return { type: 'endTurn' }
  return best.move
}

// ---------------------------------------------------------------------------
// Responding while the table waits
// ---------------------------------------------------------------------------

function justSayNoInHand(view: PlayerView): CardId | null {
  return (
    view.you.hand.find((id) => {
      const c = getCard(id)
      return c.kind === 'action' && c.action === 'justSayNo'
    }) ?? null
  )
}

function respond(view: PlayerView): Move | null {
  const p = view.pending
  if (!p) return null
  const me = view.you.id

  if (p.type === 'discard') {
    if (p.player !== me) return null
    // Shed the least useful cards: lowest bank value, and never a property that
    // is part of a set being built.
    const ranked = [...view.you.hand].sort((a, b) => keepValue(view, a) - keepValue(view, b))
    return { type: 'discard', cards: ranked.slice(0, p.count) }
  }

  if (p.type === 'justSayNo') {
    if (p.respondent !== me) return null
    const card = justSayNoInHand(view)
    if (!card) return { type: 'justSayNo', card: null }
    return worthRefusing(view, p.effect) ? { type: 'justSayNo', card } : { type: 'justSayNo', card: null }
  }

  // A payment is outstanding.
  const debt = p.debts.find((d) => !d.settled && d.debtor === me)
  if (debt) {
    const card = justSayNoInHand(view)
    // Just Say No protects PROPERTY, not cash. Spend it only when the bank
    // cannot cover the bill and the board would be raided to settle it —
    // otherwise it is better saved for a Deal Breaker, which it is the only
    // answer to.
    const cashShort = view.you.bankTotal < debt.amount
    if (card && cashShort && view.you.board.length > 0) return { type: 'justSayNo', card }
    return { type: 'pay', cards: choosePayment(view, debt.amount) }
  }

  const counter = p.debts.find(
    (d) => !d.settled && d.creditor === me && d.jsnChain.length % 2 === 1,
  )
  if (counter) {
    // Countering a refusal spends the card for cash, which is rarely worth it.
    const card = justSayNoInHand(view)
    return { type: 'justSayNo', card: card && counter.amount >= 8 ? card : null }
  }
  return null
}

/** Is this attack expensive enough to spend a Just Say No on? */
function worthRefusing(view: PlayerView, effect: PendingEffect): boolean {
  const e = effect as { kind: string; amount?: number; card?: CardId; group?: GroupKey }
  switch (e.kind) {
    case 'stealSet':
      return true // losing a whole set is close to losing the game
    case 'stealProperty': {
      // Worth it if the card comes out of a set that is nearly finished.
      const stack = view.you.board.find((b) => e.card && b.cards.includes(e.card))
      if (!stack) return false
      return stack.cards.length >= GROUPS[stack.group].setSize - 1
    }
    case 'swapProperty':
      return true
    case 'charge':
      // Same rule: only when the bank cannot cover it and property is at risk.
      return view.you.bankTotal < (e.amount ?? 0) && view.you.board.length > 0
    default:
      return false
  }
}

/**
 * Cards to hand over for a debt.
 *
 * Nothing gives change, so the aim is to clear the amount while overpaying as
 * little as possible, spending cash before property.
 */
function choosePayment(view: PlayerView, amount: number): CardId[] {
  const payable = payableCardsInView(view.you)
  if (payable.length === 0) return []

  const onBoard = new Set(view.you.board.flatMap((b) => b.cards))
  // Cash first, then property; within each, small notes first so the bot keeps
  // its big ones for a bigger bill.
  const ordered = [...payable].sort((a, b) => {
    const aProp = onBoard.has(a) ? 1 : 0
    const bProp = onBoard.has(b) ? 1 : 0
    if (aProp !== bProp) return aProp - bProp
    return getCard(a).bankValue - getCard(b).bankValue
  })

  const picked: CardId[] = []
  let total = 0
  for (const id of ordered) {
    if (total >= amount) break
    picked.push(id)
    total += getCard(id).bankValue
  }
  // Short of the amount means handing over everything, which the rules allow.
  return picked
}

/** How much the bot wants to keep a card in hand, for discard decisions. */
function keepValue(view: PlayerView, id: CardId): number {
  const c = getCard(id)
  if (c.kind === 'action' && c.action === 'justSayNo') return 100
  if (c.kind === 'action' && c.action === 'dealBreaker') return 90
  if (c.kind === 'property') {
    const stack = stackInView(view.you, c.group)
    return 50 + (stack?.cards.length ?? 0) * 10
  }
  if (c.kind === 'wild') return 60
  if (c.kind === 'rent') return 40
  return c.bankValue
}

// ---------------------------------------------------------------------------
// Scoring a turn's options
// ---------------------------------------------------------------------------

const leaderOf = (view: PlayerView): PublicPlayerView | null => {
  const rivals = view.opponents.filter((o) => !o.forfeited)
  if (rivals.length === 0) return null
  return rivals.reduce((a, b) => (b.completedSets > a.completedSets ? b : a))
}

function candidates(view: PlayerView, skill: BotSkill): Scored[] {
  const out: Scored[] = []
  const me = view.you
  const rivals = view.opponents.filter((o) => !o.forfeited)
  const leader = leaderOf(view)
  // Late in the game, disruption matters more than building.
  const pressure = leader && leader.completedSets >= SETS_TO_WIN - 1 ? 1.6 : 1

  for (const card of me.hand) {
    const c = getCard(card)

    // --- property and wilds ------------------------------------------------
    if (c.kind === 'property' || c.kind === 'wild') {
      for (const group of legalGroupsForView(view, card)) {
        const stack = stackInView(me, group)
        const held = stack?.cards.length ?? 0
        const need = GROUPS[group].setSize
        const completes = held + 1 >= need
        // Finishing a set is the only thing that actually wins.
        const score = completes ? 140 : 45 + held * 18 - (need - held) * 4
        out.push({ move: { type: 'playProperty', card, group }, score })
      }
    }

    // --- buildings ---------------------------------------------------------
    if (c.kind === 'action' && (c.action === 'house' || c.action === 'hotel')) {
      for (const group of legalGroupsForView(view, card)) {
        out.push({ move: { type: 'playBuilding', card, group }, score: 55 })
      }
    }

    // --- actions -----------------------------------------------------------
    if (c.kind === 'action') {
      switch (c.action) {
        case 'passGo':
          // Two cards for one play is nearly always good value.
          out.push({ move: { type: 'passGo', card }, score: 70 })
          break

        case 'birthday':
          if (rivals.some((o) => o.bankTotal > 0 || o.board.length > 0)) {
            out.push({ move: { type: 'birthday', card }, score: 30 + rivals.length * 8 })
          }
          break

        case 'debtCollector': {
          const target = richest(rivals)
          if (target) {
            out.push({
              move: { type: 'debtCollector', card, target: target.id },
              score: 35 + Math.min(target.bankTotal, 5) * 4,
            })
          }
          break
        }

        case 'dealBreaker': {
          const victim = rivals.find((o) => o.board.some((b) => b.complete))
          const set = victim?.board.find((b) => b.complete)
          if (victim && set) {
            // The strongest card in the deck, and it is worth more the closer
            // its victim is to winning.
            out.push({
              move: { type: 'dealBreaker', card, target: victim.id, group: set.group },
              score: (150 + victim.completedSets * 25) * pressure,
            })
          }
          break
        }

        case 'slyDeal': {
          const pick = bestLooseProperty(rivals)
          if (pick) {
            out.push({
              move: { type: 'slyDeal', card, target: pick.owner, targetCard: pick.card },
              score: (60 + pick.worth) * pressure,
            })
          }
          break
        }

        case 'forcedDeal': {
          const theirs = bestLooseProperty(rivals)
          const mine = worstLooseProperty(me)
          if (theirs && mine) {
            out.push({
              move: {
                type: 'forcedDeal',
                card,
                target: theirs.owner,
                targetCard: theirs.card,
                ownCard: mine,
              },
              score: 40 + theirs.worth,
            })
          }
          break
        }

        // Kept in hand on purpose: one is a defence, the other only works
        // alongside a rent card and is priced in below.
        case 'justSayNo':
        case 'doubleRent':
          break
      }
    }

    // --- rent --------------------------------------------------------------
    if (c.kind === 'rent') {
      for (const group of c.groups) {
        const stack = stackInView(me, group)
        if (!stack || stack.cards.length === 0) continue
        const amount = stack.rent
        if (amount <= 0) continue

        const targets = c.isWildRent ? [richest(rivals)].filter(Boolean) : rivals
        if (targets.length === 0) continue
        const collectable = targets.reduce(
          (sum, o) => sum + Math.min(o!.bankTotal + boardWorth(o!), amount),
          0,
        )
        if (collectable <= 0) continue

        const base: Move = c.isWildRent
          ? { type: 'rent', card, group, target: (targets[0] as PublicPlayerView).id }
          : { type: 'rent', card, group }
        out.push({ move: base, score: 25 + collectable * 4 })

        // Doubling is only worth the extra play when the pot is already big.
        const doubler = me.hand.find((id) => {
          const dc = getCard(id)
          return dc.kind === 'action' && dc.action === 'doubleRent'
        })
        if (doubler && view.playsRemaining >= 2 && collectable >= 4) {
          out.push({
            move: { ...base, doubleWith: [doubler] } as Move,
            score: 25 + collectable * 7,
            extraPlays: 1,
          })
        }
      }
    }

    // --- banking, as the fallback -----------------------------------------
    if (c.bankValue > 0) {
      // Worth more when the bot is poor, because being unable to pay costs
      // property, and property is what wins.
      const poor = me.bankTotal < 5 ? 14 : 0
      out.push({ move: { type: 'bank', card }, score: c.bankValue * 3 + poor })
    }
  }

  const affordable = out.filter((o) => 1 + (o.extraPlays ?? 0) <= view.playsRemaining)
  if (skill === 'easy') {
    // A weaker opponent picks from the top of the list rather than the peak.
    return affordable.map((o) => ({ ...o, score: o.score * (0.6 + Math.random() * 0.6) }))
  }
  return affordable
}

const richest = (rivals: PublicPlayerView[]): PublicPlayerView | null =>
  rivals.length === 0 ? null : rivals.reduce((a, b) => (b.bankTotal > a.bankTotal ? b : a))

const boardWorth = (p: PublicPlayerView): number =>
  p.board.reduce((sum, b) => sum + b.cards.reduce((s, id) => s + getCard(id).bankValue, 0), 0)

/** The most damaging property to take off a rival, ignoring completed sets. */
function bestLooseProperty(
  rivals: PublicPlayerView[],
): { owner: PlayerId; card: CardId; worth: number } | null {
  let best: { owner: PlayerId; card: CardId; worth: number } | null = null
  for (const o of rivals) {
    for (const stack of o.board) {
      if (stack.complete) continue // safe from Sly Deal and Forced Deal
      for (const card of stack.cards) {
        // Taking from a nearly-finished set hurts most.
        const worth = stack.cards.length * 12 + getCard(card).bankValue
        if (!best || worth > best.worth) best = { owner: o.id, card, worth }
      }
    }
  }
  return best
}

/** The property the bot minds losing least, for a Forced Deal. */
function worstLooseProperty(me: PublicPlayerView): CardId | null {
  let worst: { card: CardId; worth: number } | null = null
  for (const stack of me.board) {
    if (stack.complete) continue
    for (const card of stack.cards) {
      const worth = stack.cards.length * 12 + getCard(card).bankValue
      if (!worst || worth < worst.worth) worst = { card, worth }
    }
  }
  return worst?.card ?? null
}

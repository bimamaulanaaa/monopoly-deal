/**
 * Redaction: GameState (authoritative, secret) -> PlayerView (safe to send).
 *
 * SECURITY-CRITICAL. This is the only boundary preventing a player from reading
 * opponents' hands and the deck order out of a network response.
 *
 * It is deliberately written as a WHITELIST: PlayerView is constructed field by
 * field from nothing. It is never a clone of GameState with secrets deleted,
 * because that pattern leaks every field anyone later adds to GameState and
 * forgets to strip. If a new secret is added to GameState, the correct failure
 * mode is that it silently does not reach the client — not that it silently does.
 *
 * Two guards in view.test.ts back this up:
 *   1. A key snapshot over GameState, so adding a field fails CI until someone
 *      classifies it as public or secret.
 *   2. A property test that serializes the view and asserts no foreign card id
 *      and no rng state appears anywhere in it.
 */
import type {
  CardId,
  GameState,
  GroupKey,
  LogEntry,
  PendingState,
  PlayerId,
  PlayerState,
  PropertyStack,
} from './types'
import { bankTotal, completedSetCount, currentPlayerId, isSetComplete, rentFor } from './state'

/**
 * A property stack plus the two things every client needs but should not have
 * to recompute: whether the set is complete, and what it currently rents for.
 */
export interface PublicStack {
  group: GroupKey
  cards: CardId[]
  house: CardId | null
  hotel: CardId | null
  complete: boolean
  rent: number
}

/** What everyone may know about a player. Never includes hand contents. */
export interface PublicPlayerView {
  id: PlayerId
  name: string
  /**
   * Arketipe dan target. Sengaja TERBUKA: permainannya justru soal melihat
   * who is close to winning and take the card they need first.
   */
  /** Berapa set dari menunya yang sudah lengkap. */
  /** Count only — the identities of an opponent's cards are secret. */
  handCount: number
  bank: CardId[]
  bankTotal: number
  board: PublicStack[]
  completedSets: number
  connected: boolean
  forfeited: boolean
}

/** The requesting player additionally sees their own hand. */
export interface SelfPlayerView extends PublicPlayerView {
  hand: CardId[]
}

export interface PlayerView {
  version: number
  phase: GameState['phase']
  you: SelfPlayerView
  opponents: PublicPlayerView[]
  order: PlayerId[]
  currentPlayer: PlayerId | null
  isYourTurn: boolean
  playsRemaining: number
  /** Whether the current player has taken their start-of-turn draw. */
  hasDrawn: boolean
  /**
   * sha256 of the shuffle seed, published while the game is live. Together with
   * `seedReveal` at the end it lets any player prove the deck was never
   * re-stacked mid-game.
   */
  seedCommit: string | null
  /** Count only — deck ORDER is the most valuable secret in the game. */
  deckCount: number
  discardCount: number
  /** The top discard is face up in the physical game, so it is public. */
  discardTop: CardId | null
  pending: PendingState | null
  log: LogEntry[]
  winner: PlayerId | null
  /**
   * The shuffle seed, revealed ONLY once the game is over, so players can replay
   * and verify the deal. Null while the game is live.
   */
  seedReveal: string | null
}

function publicStack(stack: PropertyStack): PublicStack {
  return {
    group: stack.group,
    cards: [...stack.cards],
    house: stack.house,
    hotel: stack.hotel,
    complete: isSetComplete(stack),
    rent: rentFor(stack),
  }
}

function publicPlayer(p: PlayerState): PublicPlayerView {
  return {
    id: p.id,
    name: p.name,
    handCount: p.hand.length,
    bank: [...p.bank],
    bankTotal: bankTotal(p),
    board: p.board.map(publicStack),
    completedSets: completedSetCount(p),
    connected: p.connected,
    forfeited: p.forfeited,
  }
}

/**
 * Build the view for one player.
 *
 * `opts.seedReveal` is honoured only once the game is finished; passing it
 * early cannot leak it, because the field is gated on state.phase here.
 */
export function redact(
  state: GameState,
  viewerId: PlayerId,
  opts: { seedReveal?: string; seedCommit?: string } = {},
): PlayerView {
  const self = state.players.find((p) => p.id === viewerId)
  if (!self) throw new Error(`Cannot build a view for unknown player: ${viewerId}`)

  const current = currentPlayerId(state)

  return {
    version: state.version,
    phase: state.phase,
    you: { ...publicPlayer(self), hand: [...self.hand] },
    opponents: state.players.filter((p) => p.id !== viewerId).map(publicPlayer),
    order: [...state.order],
    currentPlayer: current,
    isYourTurn: current === viewerId,
    playsRemaining: state.playsRemaining,
    hasDrawn: state.hasDrawn,
    seedCommit: opts.seedCommit ?? null,
    deckCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    discardTop: state.discardPile.length ? state.discardPile[state.discardPile.length - 1] : null,
    pending: state.pending ? redactPending(state.pending) : null,
    log: state.log.map((e) => ({ seq: e.seq, actor: e.actor, message: e.message })),
    winner: state.winner,
    seedReveal: state.phase === 'finished' ? (opts.seedReveal ?? null) : null,
  }
}

/**
 * Pending states reference only cards that are already public (bank and board),
 * but they are still rebuilt by whitelist so that adding a secret field to a
 * pending state cannot leak through this path either.
 */
function redactPending(pending: PendingState): PendingState {
  switch (pending.type) {
    case 'payment':
      return {
        type: 'payment',
        id: pending.id,
        deadline: pending.deadline,
        sourceCard: pending.sourceCard,
        debts: pending.debts.map((d) => ({
          debtor: d.debtor,
          creditor: d.creditor,
          amount: d.amount,
          settled: d.settled,
          offered: [...d.offered],
          jsnChain: [...d.jsnChain],
          cancelled: d.cancelled,
        })),
      }
    case 'justSayNo':
      return {
        type: 'justSayNo',
        id: pending.id,
        deadline: pending.deadline,
        effect: pending.effect,
        respondent: pending.respondent,
        chain: [...pending.chain],
      }
    case 'discard':
      return {
        type: 'discard',
        id: pending.id,
        deadline: pending.deadline,
        player: pending.player,
        count: pending.count,
      }
  }
}

// ---------------------------------------------------------------------------
// Lookups over a view
// ---------------------------------------------------------------------------

/** Every seat at the table, including your own, in turn order. */
export function seatsOf(view: PlayerView): PublicPlayerView[] {
  const byId = new Map<PlayerId, PublicPlayerView>()
  byId.set(view.you.id, view.you)
  for (const o of view.opponents) byId.set(o.id, o)
  return view.order.map((id) => byId.get(id)).filter((p): p is PublicPlayerView => Boolean(p))
}

export function seatById(view: PlayerView, id: PlayerId): PublicPlayerView | undefined {
  if (view.you.id === id) return view.you
  return view.opponents.find((o) => o.id === id)
}

/** Display name for a seat, falling back to something harmless. */
export function nameInView(view: PlayerView, id: PlayerId | null): string {
  if (!id) return 'someone'
  return seatById(view, id)?.name ?? 'someone'
}

export function stackInView(seat: PublicPlayerView, group: GroupKey): PublicStack | undefined {
  return seat.board.find((s) => s.group === group)
}

/** Everything you could hand over to settle a debt: bank first, then board. */
export function payableCardsInView(seat: PublicPlayerView): CardId[] {
  const board: CardId[] = []
  for (const s of seat.board) {
    board.push(...s.cards)
    if (s.house) board.push(s.house)
    if (s.hotel) board.push(s.hotel)
  }
  return [...seat.bank, ...board]
}

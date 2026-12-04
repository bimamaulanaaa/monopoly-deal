/**
 * Every move a player can submit. This is the complete input alphabet of the
 * engine — if it is not in this union, it cannot happen.
 *
 * Moves are plain serializable data so they can be posted to the server, logged,
 * and replayed. `clientMoveId` is minted once per user intent (not per HTTP
 * attempt) so that a retried request is recognised as a duplicate rather than
 * applied twice.
 */
import type { CardId, GroupKey, PlayerId } from './types'

/** Start of turn: draw 2, or 5 if the hand is empty. */
export interface DrawMove {
  type: 'draw'
}

/** Bank a money or action card for its face value. */
export interface BankMove {
  type: 'bank'
  card: CardId
}

/** Lay a property or wild card into a group on your own board. */
export interface PlayPropertyMove {
  type: 'playProperty'
  card: CardId
  group: GroupKey
}

/**
 * Reassign a two-colour or multi-colour wild already on your board to its other
 * group. Free in the physical game — it does not consume one of the three plays.
 */
export interface MoveWildMove {
  type: 'moveWild'
  card: CardId
  toGroup: GroupKey
}

/** Add a House or Hotel to one of your own completed, buildable sets. */
export interface PlayBuildingMove {
  type: 'playBuilding'
  card: CardId
  group: GroupKey
}

export interface PassGoMove {
  type: 'passGo'
  card: CardId
}

/** Charge every other player $2. */
export interface BirthdayMove {
  type: 'birthday'
  card: CardId
}

/** Charge one chosen player $5. */
export interface DebtCollectorMove {
  type: 'debtCollector'
  card: CardId
  target: PlayerId
}

/**
 * Charge rent for one of your groups.
 * A colour-pair rent card charges EVERY opponent; a wild rent card charges one
 * chosen opponent. `doubleWith` optionally spends a Double The Rent card, which
 * costs an extra play.
 */
export interface RentMove {
  type: 'rent'
  card: CardId
  group: GroupKey
  /** Required for a wild rent card, ignored otherwise. */
  target?: PlayerId
  doubleWith?: CardId[]
}

/** Steal one property card that is not part of a completed set. */
export interface SlyDealMove {
  type: 'slyDeal'
  card: CardId
  target: PlayerId
  targetCard: CardId
}

/** Swap one of your property cards for one of theirs. */
export interface ForcedDealMove {
  type: 'forcedDeal'
  card: CardId
  target: PlayerId
  targetCard: CardId
  ownCard: CardId
}

/** Take an entire completed set, including any buildings on it. */
export interface DealBreakerMove {
  type: 'dealBreaker'
  card: CardId
  target: PlayerId
  group: GroupKey
}

/** End your turn. Triggers the hand-limit check. */
export interface EndTurnMove {
  type: 'endTurn'
}

/** Discard down to the hand limit. */
export interface DiscardMove {
  type: 'discard'
  cards: CardId[]
}

/** Settle a debt with cards from your bank and board. */
export interface PayMove {
  type: 'pay'
  cards: CardId[]
}

/**
 * Refuse an action aimed at you, or counter an opponent's refusal.
 * `card` null means "I decline to refuse" — used to resolve a pending state
 * without waiting for a timeout.
 */
export interface JustSayNoMove
{
  type: 'justSayNo'
  card: CardId | null
}

export type Move =
  | DrawMove
  | BankMove
  | PlayPropertyMove
  | MoveWildMove
  | PlayBuildingMove
  | PassGoMove
  | BirthdayMove
  | DebtCollectorMove
  | RentMove
  | SlyDealMove
  | ForcedDealMove
  | DealBreakerMove
  | EndTurnMove
  | DiscardMove
  | PayMove
  | JustSayNoMove

/** A move as it arrives from a client: who sent it, and its dedupe key. */
export interface SubmittedMove {
  playerId: PlayerId
  clientMoveId: string
  move: Move
}

/** Moves that consume one of the three plays per turn. */
export const PLAY_CONSUMING: ReadonlySet<Move['type']> = new Set<Move['type']>([
  'bank',
  'playProperty',
  'playBuilding',
  'passGo',
  'birthday',
  'debtCollector',
  'rent',
  'slyDeal',
  'forcedDeal',
  'dealBreaker',
])

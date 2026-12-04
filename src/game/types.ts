/**
 * Core type foundation for the card game engine.
 *
 * Design constraints that drive these shapes:
 *
 * 1. SERIALIZABLE. Every value here must survive JSON.stringify/parse intact.
 *    No Dates, no Maps, no Sets, no class instances, no reference identity.
 *    State crosses the network and is persisted as a jsonb blob.
 *
 * 2. IDS, NOT OBJECTS. State stores CardId strings only. Card definitions live
 *    in a static registry (see deck.ts) because the deck never changes at runtime.
 *    This keeps the broadcast payload small and makes it impossible to accidentally
 *    duplicate a card by copying an object.
 *
 * 3. REDACTABLE. GameState is the SERVER's full view and must never reach a client.
 *    Anything secret (hands, draw pile order) is confined to fields that the
 *    redaction step in view.ts strips or replaces with counts.
 *
 * 4. EXPLICIT PENDING INPUT. This is online multiplayer: any moment the game waits
 *    on a human is a state a player can simply never answer. Every such moment is a
 *    PendingState with a deadline and a defined automatic resolution.
 */

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------


export type PlayerId = string
export type CardId = string
export type RoomCode = string

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

/** The ten property groups. Two of them (rail, utility) take no House/Hotel. */
export type GroupKey =
  | 'brown'
  | 'lightBlue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkBlue'
  | 'rail'
  | 'utility'

export type ActionKey =
  | 'passGo'
  | 'slyDeal'
  | 'forcedDeal'
  | 'dealBreaker'
  | 'debtCollector'
  | 'birthday'
  | 'justSayNo'
  | 'doubleRent'
  | 'house'
  | 'hotel'

export type CardKind = 'money' | 'property' | 'wild' | 'rent' | 'action'

interface CardBase {
  id: CardId
  kind: CardKind
  /** Face value when banked as money. 0 means it may never be banked. */
  bankValue: number
}

export interface MoneyCard extends CardBase {
  kind: 'money'
}

export interface PropertyCard extends CardBase {
  kind: 'property'
  group: GroupKey
  name: string
}

/**
 * A wild property card. `groups` lists the groups it may occupy.
 * The multi-colour wild has every group listed and bankValue 0 — it cannot be
 * banked, and it cannot be the sole occupant used to claim a set.
 */
export interface WildCard extends CardBase {
  kind: 'wild'
  groups: GroupKey[]
  isMultiWild: boolean
}

export interface RentCard extends CardBase {
  kind: 'rent'
  /** Which groups this card can charge for. Wild rent lists all groups. */
  groups: GroupKey[]
  isWildRent: boolean
}

export interface ActionCard extends CardBase {
  kind: 'action'
  action: ActionKey
}

export type Card = MoneyCard | PropertyCard | WildCard | RentCard | ActionCard

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

/**
 * One group's worth of property on a player's board.
 * `cards` may contain both PropertyCard and WildCard ids.
 * House/Hotel are stored as card ids so they return to circulation correctly
 * when the set is broken up or paid away.
 */
export interface PropertyStack {
  group: GroupKey
  cards: CardId[]
  house: CardId | null
  hotel: CardId | null
}

export interface PlayerState {
  id: PlayerId
  name: string
  /** SECRET. Stripped for every other player during redaction. */
  hand: CardId[]
  bank: CardId[]
  board: PropertyStack[]
  connected: boolean
  /** Set when a player abandons the room; they are skipped in turn order. */
  forfeited: boolean
}

// ---------------------------------------------------------------------------
// Pending input
// ---------------------------------------------------------------------------

/**
 * A single debt owed by one player to another. Debts resolve INDEPENDENTLY —
 * each debtor may answer with their own Just Say No, and one debtor failing to
 * pay must never block the others.
 */
export interface Debt {
  debtor: PlayerId
  creditor: PlayerId
  amount: number
  settled: boolean
  /** Cards the debtor has offered so far, from bank and board only. */
  offered: CardId[]
  /**
   * Just Say No cards played over this ONE debt, alternating debtor/creditor.
   * Rent and Birthday hit several players at once and each may refuse
   * independently, so the chain lives per-debt rather than per-pending-state.
   * Odd length = currently cancelled. Even length = live.
   */
  jsnChain: CardId[]
  /** True once the debt is cancelled outright by an unanswered Just Say No. */
  cancelled: boolean
}

interface PendingBase {
  /** Unique per pending state, so a stale client response can be rejected. */
  id: string
  /** Wall-clock deadline as epoch ms, or null for no timeout. */
  deadline: number | null
}

/** A debt collection is outstanding; listed debtors must each settle. */
export interface PendingPayment extends PendingBase {
  type: 'payment'
  debts: Debt[]
  /** What created the debt, for the log and for Just Say No to cancel. */
  sourceCard: CardId
}

/**
 * An effect is suspended while its victim decides whether to cancel it.
 * `chain` records the Just Say No cards played so far; an odd length means the
 * effect is currently cancelled, an even length means it is live.
 */
export interface PendingJustSayNo extends PendingBase {
  type: 'justSayNo'
  effect: PendingEffect
  /** Whose turn it is to respond right now. */
  respondent: PlayerId
  chain: CardId[]
}

/** The current player ended their turn over the hand limit. */
export interface PendingDiscard extends PendingBase {
  type: 'discard'
  player: PlayerId
  count: number
}

export type PendingState = PendingPayment | PendingJustSayNo | PendingDiscard

/**
 * An effect that has been declared but not yet applied, because it may still be
 * cancelled. Held inside PendingJustSayNo and applied only if the chain resolves
 * in the attacker's favour.
 */
export type PendingEffect =
  | { kind: 'charge'; from: PlayerId; to: PlayerId; amount: number; sourceCard: CardId }
  | { kind: 'stealProperty'; from: PlayerId; to: PlayerId; card: CardId; sourceCard: CardId }
  | { kind: 'stealSet'; from: PlayerId; to: PlayerId; group: GroupKey; sourceCard: CardId }
  | { kind: 'swapProperty'; a: PlayerId; b: PlayerId; give: CardId; take: CardId; sourceCard: CardId }

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export type GamePhase = 'lobby' | 'playing' | 'finished'

export interface LogEntry {
  /** Monotonic, assigned by the reducer. Not a wall-clock time. */
  seq: number
  actor: PlayerId | null
  /** Pre-formatted, already free of secret information. */
  message: string
}

/**
 * The authoritative game state. SERVER ONLY — never send this to a client.
 * Use redact() in view.ts to produce a per-player view.
 */
export interface GameState {
  /** Bumped on every applied action. Used for optimistic concurrency. */
  version: number
  phase: GamePhase
  players: PlayerState[]
  /** Turn order by player id. Does not change once the game starts. */
  order: PlayerId[]
  turnIndex: number
  playsRemaining: number
  /**
   * Whether the current player has taken their start-of-turn draw yet.
   * A separate flag rather than inferring from playsRemaining, which is also 0
   * once all three plays are spent.
   */
  hasDrawn: boolean
  /** SECRET — order is hidden. Index 0 is the top of the pile. */
  drawPile: CardId[]
  discardPile: CardId[]
  pending: PendingState | null
  log: LogEntry[]
  logSeq: number
  winner: PlayerId | null
  /** Seeded so shuffles are reproducible in tests and replayable from the log. */
  rngState: string
}

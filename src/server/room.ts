/**
 * Room types, presentation, and the validation rules shared by every store
 * backend.
 *
 * The memory store and the Postgres store must agree exactly on who may join,
 * who may start, and what a client is allowed to see. Those rules live here
 * once so the two backends cannot drift apart.
 */
import { createHash } from 'node:crypto'
import type { GameState, PlayerId } from '@/game/types'
import { MAX_PLAYERS, MIN_PLAYERS } from '@/game/state'
import { type PlayerView, redact } from '@/game/view'
import type { Move } from '@/game/moves'

export interface Seat {
  id: PlayerId
  name: string
  /** Epoch ms of the last request from this seat, for the away indicator. */
  lastSeen: number
}

/**
 * Something a player said or threw.
 *
 * `throw` is a lobbed emoji aimed at one seat; it carries no game effect at all
 * and the engine never sees it. That is deliberate — it should be impossible
 * for table talk to change the state of play.
 */
export interface ChatMessage {
  id: string
  from: PlayerId
  kind: 'say' | 'emote' | 'throw'
  /** Text for `say`, a single emoji for `emote` and `throw`. */
  body: string
  /** Only for `throw`: who it is aimed at. */
  target?: PlayerId
  at: number
}

/** How many messages a room keeps. Old ones fall off the top. */
export const CHAT_LIMIT = 40
/** Longest thing anyone can say at once. */
export const CHAT_MAX_LEN = 140

export interface Room {
  code: string
  hostId: PlayerId
  seats: Seat[]
  /** Null until the host deals. */
  state: GameState | null
  seed: string | null
  seedCommit: string | null
  /** Bumped on every change clients must react to. Presence does not bump it. */
  version: number
  createdAt: number
  updatedAt: number
  /** Table talk. Never read by the rules engine. */
  messages: ChatMessage[]
}

/** Rooms are dropped after this long without a request. */
export const ROOM_TTL_MS = 1000 * 60 * 60 * 6
/** How long a seat can go quiet before rivals see them as away. */
export const AWAY_AFTER_MS = 20_000
/** How many times a losing optimistic write retries before giving up. */
export const CAS_RETRY_BUDGET = 3

/** The emoji that can be thrown. Kept to a short, safe set. */
export const THROWABLES = ['🥚', '🍅', '🎉', '🔥', '💀', '🤡'] as const

/** Reactions that are not aimed at anyone. */
export const EMOTES = ['😀', '😭', '😡', '😱', '👏', '🤔', '🙈', '💸'] as const

export type FailureCode =
  | 'NO_SUCH_ROOM'
  | 'ROOM_FULL'
  | 'ALREADY_STARTED'
  | 'NOT_IN_ROOM'
  | 'NOT_HOST'
  | 'NEED_MORE_PLAYERS'
  | 'NOT_STARTED'
  | 'NAME_TAKEN'
  | 'ILLEGAL_MOVE'
  | 'CONFLICT'
  | 'STORE_ERROR'
  | 'BAD_MESSAGE'

export type Failure = { ok: false; code: FailureCode; message: string }

export const fail = (code: FailureCode, message: string): Failure => ({ ok: false, code, message })

export const sha256 = (input: string): string => createHash('sha256').update(input).digest('hex')

export function cleanName(name: string, seatNumber: number): string {
  const trimmed = (name ?? '').trim().replace(/\s+/g, ' ').slice(0, 14)
  return trimmed.length > 0 ? trimmed : `Player ${seatNumber}`
}

// ---------------------------------------------------------------------------
// Shared validation
// ---------------------------------------------------------------------------

/**
 * Decide what a join attempt means.
 *
 * `rejoin` covers a player returning to a seat they already hold — allowed at
 * any time, mid-game included, because a dropped phone must be able to come
 * back. A NEW player is only admitted before the deal.
 */
export function planJoin(
  room: Room,
  playerId: PlayerId,
  name: string,
):
  | Failure
  | { kind: 'rejoin' }
  | { kind: 'rename'; seats: Seat[] }
  | { kind: 'seat'; seats: Seat[] } {
  const existing = room.seats.find((s) => s.id === playerId)

  if (existing) {
    // Re-posting a join with a different name is how a player renames
    // themselves, which also covers arriving via an invite link and only then
    // being asked who they are. Only allowed before the deal, because names
    // are baked into the game state at that point.
    const wanted = name.trim() ? cleanName(name, room.seats.indexOf(existing) + 1) : existing.name
    if (wanted === existing.name || room.state) return { kind: 'rejoin' }

    if (room.seats.some((s) => s.id !== playerId && s.name.toLowerCase() === wanted.toLowerCase())) {
      return fail('NAME_TAKEN', 'Someone in the room is already using that name.')
    }
    return {
      kind: 'rename',
      seats: room.seats.map((s) => (s.id === playerId ? { ...s, name: wanted, lastSeen: Date.now() } : s)),
    }
  }

  if (room.state) return fail('ALREADY_STARTED', 'That game has already started.')
  if (room.seats.length >= MAX_PLAYERS) return fail('ROOM_FULL', `That room is full (${MAX_PLAYERS} max).`)

  const wanted = cleanName(name, room.seats.length + 1)
  if (room.seats.some((s) => s.name.toLowerCase() === wanted.toLowerCase())) {
    return fail('NAME_TAKEN', 'Someone in the room is already using that name.')
  }
  return { kind: 'seat', seats: [...room.seats, { id: playerId, name: wanted, lastSeen: Date.now() }] }
}

export function planStart(room: Room, playerId: PlayerId): Failure | null {
  if (room.hostId !== playerId) return fail('NOT_HOST', 'Only the host can start the game.')
  if (room.state) return fail('ALREADY_STARTED', 'That game has already started.')
  if (room.seats.length < MIN_PLAYERS) {
    return fail('NEED_MORE_PLAYERS', `You need at least ${MIN_PLAYERS} players.`)
  }
  return null
}

export function planMove(room: Room, playerId: PlayerId): Failure | null {
  if (!room.seats.some((s) => s.id === playerId)) return fail('NOT_IN_ROOM', 'You are not in that room.')
  if (!room.state) return fail('NOT_STARTED', 'That game has not started yet.')
  return null
}

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

export interface Lobby {
  code: string
  hostId: PlayerId
  youId: PlayerId
  players: Array<{ id: PlayerId; name: string; connected: boolean }>
  started: boolean
  minPlayers: number
  maxPlayers: number
}

export function lobbyOf(room: Room, youId: PlayerId): Lobby {
  const now = Date.now()
  return {
    code: room.code,
    hostId: room.hostId,
    youId,
    players: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      connected: now - s.lastSeen < AWAY_AFTER_MS,
    })),
    started: Boolean(room.state),
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
  }
}

/**
 * Build the redacted view for one player, marking quiet rivals as away and
 * revealing the seed only once the game is over.
 */
export function viewOf(room: Room, playerId: PlayerId): PlayerView | null {
  if (!room.state) return null
  const now = Date.now()
  const withPresence: GameState = {
    ...room.state,
    players: room.state.players.map((p) => {
      const seat = room.seats.find((s) => s.id === p.id)
      return { ...p, connected: seat ? now - seat.lastSeen < AWAY_AFTER_MS : false }
    }),
  }
  return redact(withPresence, playerId, {
    seedReveal: room.seed ?? undefined,
    seedCommit: room.seedCommit ?? undefined,
  })
}

// ---------------------------------------------------------------------------
// Backend contract
// ---------------------------------------------------------------------------

export type StoreOk = { ok: true; room: Room }
export type MoveOk = { ok: true; room: Room; replayed: boolean }

/**
 * Validate and normalise something a player wants to send.
 *
 * Returns the message to append, or a failure. Text is trimmed and capped;
 * emoji are checked against the fixed lists so a client cannot smuggle
 * arbitrary content through the emote path.
 */
export function planMessage(
  room: Room,
  from: PlayerId,
  kind: ChatMessage['kind'],
  body: string,
  target?: PlayerId,
): Failure | { message: ChatMessage } {
  if (!room.seats.some((s) => s.id === from)) return fail('NOT_IN_ROOM', 'You are not in that room.')

  if (kind === 'say') {
    const text = body.trim().replace(/\s+/g, ' ').slice(0, CHAT_MAX_LEN)
    if (text.length === 0) return fail('BAD_MESSAGE', 'Nothing to send.')
    return { message: { id: msgId(room), from, kind, body: text, at: Date.now() } }
  }

  if (kind === 'emote') {
    if (!(EMOTES as readonly string[]).includes(body)) return fail('BAD_MESSAGE', 'Unknown reaction.')
    return { message: { id: msgId(room), from, kind, body, at: Date.now() } }
  }

  // A throw needs a real, different seat to aim at.
  if (!(THROWABLES as readonly string[]).includes(body)) return fail('BAD_MESSAGE', 'You cannot throw that.')
  if (!target || target === from) return fail('BAD_MESSAGE', 'Pick someone else to aim at.')
  if (!room.seats.some((s) => s.id === target)) return fail('BAD_MESSAGE', 'They are not at this table.')
  return { message: { id: msgId(room), from, kind, body, target, at: Date.now() } }
}

/** Ids are per-room and monotonic, so clients can dedupe and order. */
function msgId(room: Room): string {
  const last = room.messages[room.messages.length - 1]
  const n = last ? Number(last.id.split('-')[1] ?? 0) + 1 : 1
  return `m-${n}`
}

/** Append a message, keeping the room's history bounded. */
export function withMessage(room: Room, message: ChatMessage): ChatMessage[] {
  return [...room.messages, message].slice(-CHAT_LIMIT)
}

export interface RoomStore {
  /** Human-readable backend name, for diagnostics. */
  readonly kind: 'memory' | 'supabase'
  create(name: string, playerId: PlayerId): Promise<StoreOk | Failure>
  join(code: string, name: string, playerId: PlayerId): Promise<StoreOk | Failure>
  start(code: string, playerId: PlayerId): Promise<StoreOk | Failure>
  move(
    code: string,
    playerId: PlayerId,
    clientMoveId: string,
    move: Move,
  ): Promise<MoveOk | (Failure & { room?: Room })>
  get(code: string, playerId: PlayerId | null): Promise<StoreOk | Failure>
  say(
    code: string,
    from: PlayerId,
    kind: ChatMessage['kind'],
    body: string,
    target?: PlayerId,
  ): Promise<StoreOk | Failure>
}

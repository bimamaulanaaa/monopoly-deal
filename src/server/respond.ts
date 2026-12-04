/**
 * Shared helpers for the room routes: identity, and the single response shape
 * every endpoint returns.
 *
 * One payload serves both the lobby and the live game, so a client has exactly
 * one thing to fetch and one thing to diff. `version` is the doorbell value.
 */
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { type ChatMessage, type Lobby, type Room, lobbyOf, viewOf } from './store'
import type { PlayerView } from '@/game/view'
import { IDENTITY_COOKIE, identityCookieOptions, mintIdentity, readIdentity } from './identity'

export interface RoomPayload {
  version: number
  lobby: Lobby
  /** Null while the room is still in the lobby. */
  view: PlayerView | null
  /** Table talk. Rides along with the snapshot, so chat needs no extra poll. */
  messages: ChatMessage[]
}

export async function currentPlayerId(): Promise<string | null> {
  const jar = await cookies()
  return readIdentity(jar.get(IDENTITY_COOKIE)?.value)
}

/**
 * Return the caller's id, minting and setting a new identity if they do not
 * have one yet. Only the endpoints that grant a seat should mint.
 */
export async function ensurePlayerId(): Promise<string> {
  const jar = await cookies()
  const existing = readIdentity(jar.get(IDENTITY_COOKIE)?.value)
  if (existing) return existing
  const { playerId, cookie } = mintIdentity()
  jar.set(IDENTITY_COOKIE, cookie, identityCookieOptions)
  return playerId
}

export function payloadFor(room: Room, playerId: string): RoomPayload {
  return {
    version: room.version,
    lobby: lobbyOf(room, playerId),
    view: viewOf(room, playerId),
    messages: room.messages,
  }
}

export function ok(room: Room, playerId: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ...payloadFor(room, playerId), ...extra }, {
    // Room state is per-player and changes constantly.
    headers: { 'Cache-Control': 'no-store' },
  })
}

const STATUS: Record<string, number> = {
  NO_SUCH_ROOM: 404,
  NOT_IN_ROOM: 403,
  NOT_HOST: 403,
  ROOM_FULL: 409,
  ALREADY_STARTED: 409,
  NEED_MORE_PLAYERS: 409,
  NOT_STARTED: 409,
  NAME_TAKEN: 409,
  ILLEGAL_MOVE: 422,
  BAD_REQUEST: 400,
  BAD_CODE: 400,
  BAD_MESSAGE: 400,
  // Lost the optimistic-concurrency race repeatedly: the client should retry.
  CONFLICT: 409,
  STORE_ERROR: 503,
}

export function problem(
  code: string,
  message: string,
  extra: RoomPayload | Record<string, unknown> = {},
) {
  return NextResponse.json(
    { error: { code, message }, ...extra },
    { status: STATUS[code] ?? 400, headers: { 'Cache-Control': 'no-store' } },
  )
}

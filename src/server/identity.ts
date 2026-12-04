/**
 * Player identity: an HMAC-signed, HttpOnly, first-party cookie holding a random
 * id. No signup, no third party, nothing for a player to remember.
 *
 * The signature is what matters: it stops a player editing the cookie to claim
 * someone else's seat. The id itself is opaque and meaningless on its own — a
 * seat is only granted by POST /rooms or POST /rooms/:code/join.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

export const IDENTITY_COOKIE = 'deal_pid'
/** Long enough that a game is never interrupted by an expiring identity. */
export const IDENTITY_MAX_AGE = 60 * 60 * 24 * 30

/**
 * In production the secret MUST come from the environment; a shared default
 * would let anyone forge an identity. Development gets a fixed fallback so the
 * app runs with zero configuration.
 */
function secret(): string {
  const fromEnv = process.env.GAME_SECRET
  if (fromEnv && fromEnv.length >= 16) return fromEnv
  if (process.env.NODE_ENV === 'production') {
    throw new Error('GAME_SECRET must be set to at least 16 characters in production')
  }
  return 'dev-only-insecure-secret-do-not-ship'
}

const sign = (value: string): string =>
  createHmac('sha256', secret()).update(value).digest('base64url')

export function mintIdentity(): { playerId: string; cookie: string } {
  const playerId = randomUUID()
  return { playerId, cookie: `${playerId}.${sign(playerId)}` }
}

/** Verify a cookie value and return the id it carries, or null. */
export function readIdentity(cookie: string | undefined): string | null {
  if (!cookie) return null
  const dot = cookie.lastIndexOf('.')
  if (dot <= 0) return null
  const playerId = cookie.slice(0, dot)
  const provided = cookie.slice(dot + 1)
  const expected = sign(playerId)
  // Constant-time compare so the signature cannot be probed byte by byte.
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return null
  return timingSafeEqual(a, b) ? playerId : null
}

export const identityCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: IDENTITY_MAX_AGE,
}

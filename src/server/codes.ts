/**
 * Room codes.
 *
 * Four characters from a 31-character alphabet with every visually ambiguous
 * glyph removed (no 0/O, no 1/I/L), because these get read aloud across a room
 * and typed on phone keyboards. ~923k combinations, and codes are only required
 * to be unique among rooms that are still open, so they recycle naturally.
 */
import { randomInt } from 'node:crypto'

export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const CODE_LENGTH = 4

export function generateCode(): string {
  let out = ''
  for (let i = 0; i < CODE_LENGTH; i++) {
    // randomInt is uniform and rejection-samples internally.
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  }
  return out
}

/**
 * Accept what a human typed: trim, upper-case, drop separators like spaces and
 * dashes. Anything left that is not in the alphabet is REJECTED rather than
 * remapped — 0/O and 1/I/L are excluded from the alphabet precisely because
 * they are ambiguous, so silently folding them onto a nearby letter could send
 * a player into somebody else's room.
 */
export function normaliseCode(input: string): string | null {
  const cleaned = input.trim().toUpperCase().replace(/[\s-]/g, '')
  if (cleaned.length !== CODE_LENGTH) return null
  for (const ch of cleaned) if (!CODE_ALPHABET.includes(ch)) return null
  return cleaned
}

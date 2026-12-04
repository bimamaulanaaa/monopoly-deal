/**
 * Deterministic, serializable pseudo-randomness.
 *
 * The engine must be a pure function of (state, move). Math.random() would make
 * replay, testing and server/client agreement impossible, so all randomness comes
 * from an explicit state string carried inside GameState.
 *
 * This also enables commit-and-reveal fairness: the server publishes
 * sha256(seed) when the game starts and reveals `seed` when it finishes, so any
 * player can replay the shuffle and confirm the deck was never re-stacked
 * mid-game. That turns "trust the server" into "verify the server".
 *
 * Algorithm is mulberry32 — small, fast, and good enough for shuffling a
 * 106-card deck. It is NOT cryptographically secure and must never be used to
 * generate the seed itself; seeds come from crypto.randomUUID() on the server.
 */

/** xmur3 string hash, used to turn a seed string into a 32-bit state. */
function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return (h ^= h >>> 16) >>> 0
}

/** Encode/decode the 32-bit counter as a compact string for JSON storage. */
function encode(n: number): string {
  return (n >>> 0).toString(36)
}

function decode(s: string): number {
  const n = parseInt(s, 36)
  if (!Number.isFinite(n)) throw new Error(`Invalid rng state: ${s}`)
  return n >>> 0
}

/** Derive the initial rng state from a seed string. */
export function seedToState(seed: string): string {
  return encode(hashSeed(seed))
}

/** One mulberry32 step. Returns a uint32 and the advanced state. */
function step(state: string): [number, string] {
  let a = decode(state)
  a = (a + 0x6d2b79f5) >>> 0
  let t = a
  t = Math.imul(t ^ (t >>> 15), 1 | t)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  const out = ((t ^ (t >>> 14)) >>> 0)
  return [out, encode(a)]
}

/**
 * Uniform integer in [0, maxExclusive) with rejection sampling, so the result is
 * unbiased rather than skewed by the modulo of a non-power-of-two range.
 */
export function nextInt(state: string, maxExclusive: number): [number, string] {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error(`nextInt requires a positive integer bound, got ${maxExclusive}`)
  }
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive
  let s = state
  // Rejection is astronomically unlikely to loop more than a couple of times.
  for (;;) {
    const [v, next] = step(s)
    s = next
    if (v < limit) return [v % maxExclusive, s]
  }
}

/**
 * Fisher-Yates shuffle. Returns a NEW array and the advanced state; the input is
 * never mutated, so it is safe to call on frozen deck data.
 */
export function shuffle<T>(items: readonly T[], state: string): [T[], string] {
  const out = [...items]
  let s = state
  for (let i = out.length - 1; i > 0; i--) {
    const [j, next] = nextInt(s, i + 1)
    s = next
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return [out, s]
}

import { describe, it, expect } from 'vitest'
import { seedToState, nextInt, shuffle } from './rng'
import { allCardIds } from './deck'

describe('seeded rng', () => {
  it('is deterministic: the same seed always gives the same sequence', () => {
    const run = () => {
      let s = seedToState('table-seed-1')
      const out: number[] = []
      for (let i = 0; i < 50; i++) {
        const [v, next] = nextInt(s, 1000)
        out.push(v)
        s = next
      }
      return out
    }
    expect(run()).toEqual(run())
  })

  it('gives different sequences for different seeds', () => {
    const first = (seed: string) => nextInt(seedToState(seed), 1_000_000)[0]
    const a = first('seed-a')
    const b = first('seed-b')
    expect(a).not.toBe(b)
  })

  it('survives a JSON round trip of its state', () => {
    let s = seedToState('round-trip')
    ;[, s] = nextInt(s, 100)
    const revived = JSON.parse(JSON.stringify({ s })).s
    expect(nextInt(revived, 100)).toEqual(nextInt(s, 100))
  })

  it('stays inside the requested bound', () => {
    let s = seedToState('bounds')
    for (let i = 0; i < 2000; i++) {
      const [v, next] = nextInt(s, 6)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(6)
      s = next
    }
  })

  it('rejects a non-positive bound', () => {
    expect(() => nextInt(seedToState('x'), 0)).toThrow(/positive integer/)
    expect(() => nextInt(seedToState('x'), -3)).toThrow(/positive integer/)
  })

  it('is roughly uniform over a small range', () => {
    let s = seedToState('uniformity')
    const buckets = new Array(6).fill(0)
    const n = 60_000
    for (let i = 0; i < n; i++) {
      const [v, next] = nextInt(s, 6)
      buckets[v]++
      s = next
    }
    // Expect ~10000 per bucket; allow a generous 5% band so this never flakes.
    for (const b of buckets) {
      expect(b).toBeGreaterThan((n / 6) * 0.95)
      expect(b).toBeLessThan((n / 6) * 1.05)
    }
  })
})

describe('shuffle', () => {
  it('returns a true permutation, losing and inventing nothing', () => {
    const ids = allCardIds()
    const [shuffled] = shuffle(ids, seedToState('deal'))
    expect(shuffled).toHaveLength(ids.length)
    expect([...shuffled].sort()).toEqual([...ids].sort())
  })

  it('does not mutate its input', () => {
    const ids = allCardIds()
    const before = [...ids]
    shuffle(ids, seedToState('no-mutate'))
    expect(ids).toEqual(before)
  })

  it('actually reorders the deck', () => {
    const ids = allCardIds()
    const [shuffled] = shuffle(ids, seedToState('reorder'))
    expect(shuffled).not.toEqual(ids)
  })

  it('is reproducible from the seed, which is what makes the game verifiable', () => {
    const ids = allCardIds()
    const [a] = shuffle(ids, seedToState('same-seed'))
    const [b] = shuffle(ids, seedToState('same-seed'))
    expect(a).toEqual(b)
  })

  it('gives a different deal for a different seed', () => {
    const ids = allCardIds()
    const [a] = shuffle(ids, seedToState('deal-1'))
    const [b] = shuffle(ids, seedToState('deal-2'))
    expect(a).not.toEqual(b)
  })

  it('handles empty and single-element inputs', () => {
    expect(shuffle([], seedToState('e'))[0]).toEqual([])
    expect(shuffle(['only'], seedToState('s'))[0]).toEqual(['only'])
  })
})

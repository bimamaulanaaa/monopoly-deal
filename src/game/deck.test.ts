import { describe, it, expect } from 'vitest'
import {
  DECK,
  GROUPS,
  GROUP_KEYS,
  TOTAL_PLAYING_CARDS,
  getCard,
  allCardIds,
  HOUSE_BONUS,
  HOTEL_BONUS,
} from './deck'
import { GROUP_THEME } from './theme'
import type { GroupKey } from './types'

const count = (fn: (c: (typeof DECK)[number]) => boolean) => DECK.filter(fn).length

describe('deck size', () => {
  it('contains exactly 106 playing cards', () => {
    expect(DECK.length).toBe(TOTAL_PLAYING_CARDS)
  })

  it('breaks down into the expected card kinds', () => {
    const byKind = {
      money: count((c) => c.kind === 'money'),
      property: count((c) => c.kind === 'property'),
      wild: count((c) => c.kind === 'wild'),
      rent: count((c) => c.kind === 'rent'),
      action: count((c) => c.kind === 'action'),
    }
    expect(byKind).toEqual({ money: 20, property: 28, wild: 11, rent: 13, action: 34 })
    const sum = Object.values(byKind).reduce((a, b) => a + b, 0)
    expect(sum).toBe(TOTAL_PLAYING_CARDS)
  })

  it('gives every card a unique id', () => {
    const ids = allCardIds()
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('resolves every id back to its card', () => {
    for (const id of allCardIds()) expect(getCard(id).id).toBe(id)
  })

  it('throws on an unknown id', () => {
    expect(() => getCard('nope')).toThrow(/Unknown card id/)
  })
})

describe('property groups', () => {
  it('has a rent ladder entry for every card in the set', () => {
    for (const key of GROUP_KEYS) {
      expect(GROUPS[key].rent, `${key} rent ladder length`).toHaveLength(GROUPS[key].setSize)
    }
  })

  it('has strictly increasing rent as the set fills up', () => {
    for (const key of GROUP_KEYS) {
      const rent = GROUPS[key].rent
      for (let i = 1; i < rent.length; i++) {
        expect(rent[i], `${key} rent[${i}] > rent[${i - 1}]`).toBeGreaterThan(rent[i - 1])
      }
    }
  })

  it('deals exactly setSize property cards for each group', () => {
    for (const key of GROUP_KEYS) {
      const n = count((c) => c.kind === 'property' && c.group === key)
      expect(n, `${key} card count`).toBe(GROUPS[key].setSize)
    }
  })

  it('totals 28 property cards across all groups', () => {
    const total = GROUP_KEYS.reduce((a, k) => a + GROUPS[k].setSize, 0)
    expect(total).toBe(28)
  })

  it('marks only rail and utility as unbuildable', () => {
    const unbuildable = GROUP_KEYS.filter((k) => !GROUPS[k].buildable)
    expect(unbuildable.sort()).toEqual(['rail', 'utility'])
  })

  it('names every property card in every group', () => {
    for (const key of GROUP_KEYS) {
      expect(GROUP_THEME[key].cards, `${key} names`).toHaveLength(GROUPS[key].setSize)
      for (const name of GROUP_THEME[key].cards) expect(name.length).toBeGreaterThan(0)
    }
  })

  it('gives every group a distinct colour and a distinct glyph', () => {
    const hexes = GROUP_KEYS.map((k) => GROUP_THEME[k].hex)
    const glyphs = GROUP_KEYS.map((k) => GROUP_THEME[k].glyph)
    expect(new Set(hexes).size, 'distinct hex per group').toBe(GROUP_KEYS.length)
    expect(new Set(glyphs).size, 'distinct glyph per group').toBe(GROUP_KEYS.length)
  })
})

describe('money', () => {
  it('has the expected denomination spread', () => {
    const byValue: Record<number, number> = {}
    for (const c of DECK) if (c.kind === 'money') byValue[c.bankValue] = (byValue[c.bankValue] ?? 0) + 1
    expect(byValue).toEqual({ 1: 6, 2: 5, 3: 3, 4: 3, 5: 2, 10: 1 })
  })

  it('totals $57 of pure money cards', () => {
    const total = DECK.filter((c) => c.kind === 'money').reduce((a, c) => a + c.bankValue, 0)
    expect(total).toBe(6 * 1 + 5 * 2 + 3 * 3 + 3 * 4 + 2 * 5 + 10)
  })
})

describe('wild property cards', () => {
  it('has 2 multi-colour wilds that cannot be banked', () => {
    const multi = DECK.filter((c) => c.kind === 'wild' && c.isMultiWild)
    expect(multi).toHaveLength(2)
    for (const c of multi) expect(c.bankValue, 'multi-wild is unbankable').toBe(0)
  })

  it('gives every multi-colour wild access to all ten groups', () => {
    for (const c of DECK) {
      if (c.kind === 'wild' && c.isMultiWild) expect(c.groups.sort()).toEqual([...GROUP_KEYS].sort())
    }
  })

  it('gives every two-colour wild exactly two distinct real groups and a bankable value', () => {
    for (const c of DECK) {
      if (c.kind !== 'wild' || c.isMultiWild) continue
      expect(c.groups, `${c.id} groups`).toHaveLength(2)
      expect(new Set(c.groups).size, `${c.id} distinct`).toBe(2)
      expect(c.bankValue, `${c.id} bankable`).toBeGreaterThan(0)
      for (const g of c.groups) expect(GROUP_KEYS).toContain(g)
    }
  })

  it('has 9 two-colour wilds', () => {
    expect(count((c) => c.kind === 'wild' && !c.isMultiWild)).toBe(9)
  })
})

describe('rent cards', () => {
  it('has 3 wild rent cards and 10 colour-pair rent cards', () => {
    expect(count((c) => c.kind === 'rent' && c.isWildRent)).toBe(3)
    expect(count((c) => c.kind === 'rent' && !c.isWildRent)).toBe(10)
  })

  it('covers every group across the five colour-pair rent cards', () => {
    const covered = new Set<GroupKey>()
    for (const c of DECK) {
      if (c.kind === 'rent' && !c.isWildRent) for (const g of c.groups) covered.add(g)
    }
    expect([...covered].sort()).toEqual([...GROUP_KEYS].sort())
  })

  it('pairs each colour-pair rent card with exactly two groups', () => {
    for (const c of DECK) {
      if (c.kind === 'rent' && !c.isWildRent) expect(c.groups, `${c.id}`).toHaveLength(2)
    }
  })
})

describe('action cards', () => {
  it('has the expected count of each action', () => {
    const byAction: Record<string, number> = {}
    for (const c of DECK) if (c.kind === 'action') byAction[c.action] = (byAction[c.action] ?? 0) + 1
    expect(byAction).toEqual({
      passGo: 10,
      slyDeal: 3,
      forcedDeal: 3,
      dealBreaker: 2,
      debtCollector: 3,
      birthday: 3,
      justSayNo: 3,
      doubleRent: 2,
      house: 3,
      hotel: 2,
    })
  })

  it('makes every action card bankable as money', () => {
    for (const c of DECK) {
      if (c.kind === 'action') expect(c.bankValue, `${c.id}`).toBeGreaterThan(0)
    }
  })

  it('gives a hotel a bigger rent bonus than a house', () => {
    expect(HOTEL_BONUS).toBeGreaterThan(HOUSE_BONUS)
  })
})

describe('invariants that must hold for the game to be playable', () => {
  it('has enough property cards for three players to reach three sets', () => {
    const smallestThree = GROUP_KEYS.map((k) => GROUPS[k].setSize).sort((a, b) => a - b).slice(0, 3)
    const cheapestWin = smallestThree.reduce((a, b) => a + b, 0)
    expect(cheapestWin).toBeLessThanOrEqual(28)
  })

  it('only ever assigns wilds to groups that exist', () => {
    for (const c of DECK) {
      if (c.kind === 'wild' || c.kind === 'rent') {
        for (const g of c.groups) expect(GROUPS[g], `${c.id} -> ${g}`).toBeDefined()
      }
    }
  })
})

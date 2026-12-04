import { describe, it, expect } from 'vitest'
import { GROUP_THEME, contrastRatio, inkFor, readableOn, INK, PAPER } from './theme'
import { GROUP_KEYS } from './deck'

/** WCAG AA for normal-size text. */
const AA = 4.5

describe('every property colour carries readable text', () => {
  it('picks a text colour above the AA threshold for all ten groups', () => {
    for (const key of GROUP_KEYS) {
      const bg = GROUP_THEME[key].hex
      const fg = readableOn(bg)
      expect(contrastRatio(bg, fg), `${key} (${bg}) with ${fg}`).toBeGreaterThanOrEqual(AA)
    }
  })

  it('does not simply answer white every time', () => {
    // White was the old hardcoded answer and failed on most of the palette.
    const choices = GROUP_KEYS.map((k) => readableOn(GROUP_THEME[k].hex))
    expect(choices).toContain(INK)
    expect(choices).toContain(PAPER)
  })

  it('agrees with the known-good answers for the extremes', () => {
    // Yellow is the clearest case: white on it is almost unreadable.
    expect(readableOn(GROUP_THEME.yellow.hex)).toBe(INK)
    // The rails group is nearly black, so white is the only option.
    expect(readableOn(GROUP_THEME.rail.hex)).toBe(PAPER)
  })
})

describe('contrast maths', () => {
  it('scores the known extremes correctly', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })

  it('is symmetric', () => {
    expect(contrastRatio('#123456', '#abcdef')).toBeCloseTo(contrastRatio('#abcdef', '#123456'), 6)
  })

  it('handles shorthand hex', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 1)
  })
})

describe('chrome colours used as text', () => {
  // These sit on the cloth and on the pale seats; both must pass.
  const CLOTH = '#b9ccd8'
  const SEAT = '#fdfaf3'

  it('keeps the muted label colour readable on cloth and on seats', () => {
    const inkSoft = '#44505b'
    expect(contrastRatio(inkSoft, CLOTH)).toBeGreaterThanOrEqual(AA)
    expect(contrastRatio(inkSoft, SEAT)).toBeGreaterThanOrEqual(AA)
  })

  it('keeps money figures readable on cloth and on seats', () => {
    const redInk = '#96171c'
    expect(contrastRatio(redInk, CLOTH)).toBeGreaterThanOrEqual(AA)
    expect(contrastRatio(redInk, SEAT)).toBeGreaterThanOrEqual(AA)
  })
})

describe('group colours used as small text on a card', () => {
  it('darkens every group colour until it is readable on paper', () => {
    for (const key of GROUP_KEYS) {
      const raw = GROUP_THEME[key].hex
      const ink = inkFor(raw)
      expect(contrastRatio(ink, PAPER), `${key}: ${raw} -> ${ink}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('leaves an already-dark colour essentially alone', () => {
    // The rails colour is nearly black and already passes, so it should not be
    // dragged further towards black for no reason.
    const rail = GROUP_THEME.rail.hex
    expect(contrastRatio(inkFor(rail), PAPER)).toBeGreaterThanOrEqual(4.5)
    expect(inkFor(rail).toLowerCase()).toBe(rail.toLowerCase())
  })

  it('has to work hardest on yellow, which is the worst case', () => {
    // Yellow on white is 1.58 raw; this is the case that proves the point.
    expect(contrastRatio(GROUP_THEME.yellow.hex, PAPER)).toBeLessThan(2)
    expect(contrastRatio(inkFor(GROUP_THEME.yellow.hex), PAPER)).toBeGreaterThanOrEqual(4.5)
  })
})

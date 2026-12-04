/**
 * Original naming for the property groups.
 *
 * The mechanics of this game are reused from a well-known commercial card game,
 * but its street names and branding are trademarked. Everything player-visible
 * is original and themed as districts of a fictional city.
 *
 * The engine only ever refers to GroupKey, so the entire theme can be swapped
 * from this file without touching a single line of the rules.
 */
import type { GroupKey } from './types'

export interface GroupTheme {
  /** Player-visible group name. */
  label: string
  /** Bright, saturated identity colour. Refined against the design spec. */
  hex: string
  /**
   * Colourblind-safe secondary channel. Colour alone can never be the only
   * differentiator between groups.
   */
  glyph: string
  /** Individual card names, one per card in the set. */
  cards: string[]
}

export const GROUP_THEME: Record<GroupKey, GroupTheme> = {
  brown: {
    label: 'Dockside',
    hex: '#8B5E3C',
    glyph: '⚓',
    cards: ['Tannery', 'Salt Quay'],
  },
  lightBlue: {
    label: 'Riverside',
    hex: '#5EC8F2',
    glyph: '≈',
    cards: ['Willow', 'Mill Cross', 'Heron Quay'],
  },
  pink: {
    label: 'Old Town',
    hex: '#F25EA8',
    glyph: '❖',
    cards: ['Cobbler', 'Chapel', 'Lantern'],
  },
  orange: {
    label: 'Market Row',
    hex: '#FF8A3D',
    glyph: '▲',
    cards: ['Spice Row', 'Baker Yard', 'Weigh Walk'],
  },
  red: {
    label: 'Theatre District',
    hex: '#F0453A',
    glyph: '★',
    cards: ['Gaslight', 'Velvet', 'Encore'],
  },
  yellow: {
    label: 'Sunset Strip',
    hex: '#FFC53D',
    glyph: '☀',
    cards: ['Neon Mile', 'Palm Row', 'Dune Blvd'],
  },
  green: {
    label: 'Business Park',
    hex: '#2FBF71',
    glyph: '■',
    cards: ['Cedar', 'Foundry', 'Atrium'],
  },
  darkBlue: {
    label: 'Skyline',
    hex: '#2F5BD9',
    glyph: '◆',
    cards: ['Summit', 'Skydeck'],
  },
  rail: {
    label: 'Transit Lines',
    hex: '#3F3F52',
    glyph: '⬤',
    cards: ['North Line', 'Loop Line', 'Harbour', 'Airport'],
  },
  utility: {
    label: 'Public Works',
    hex: '#9C6ADE',
    glyph: '⚡',
    cards: ['Water Co', 'Power Co'],
  },
}

// ---------------------------------------------------------------------------
// Readable text on a coloured surface
// ---------------------------------------------------------------------------

/**
 * WCAG relative luminance of an #rrggbb colour.
 */
export function relativeLuminance(hex: string): number {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  const channel = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  )
}

/** WCAG contrast ratio between two #rrggbb colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

export const INK = '#14181f'
export const PAPER = '#ffffff'

/**
 * Pick the text colour that reads best on `background`.
 *
 * Hardcoding white was wrong for seven of the ten property colours — white on
 * yellow scored 1.58 where dark ink scores 11.27 — so the choice is computed
 * rather than assumed. Every group colour has at least one option above the
 * 4.5 threshold, which `theme.test.ts` locks in.
 */
export function readableOn(background: string): string {
  return contrastRatio(background, INK) >= contrastRatio(background, PAPER) ? INK : PAPER
}

/**
 * A version of `colour` dark enough to use as TEXT on `background`.
 *
 * The group colours are chosen to be vivid as fills. Used directly as small
 * text on a white card they fail badly — yellow scores 1.58 — so this walks the
 * colour towards black until it clears the threshold, keeping the hue so the
 * group is still recognisable.
 */
export function inkFor(colour: string, background = PAPER, target = 4.6): string {
  const h = colour.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  let r = (n >> 16) & 255
  let g = (n >> 8) & 255
  let b = n & 255

  const hex = () =>
    '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

  // Aim slightly past 4.5: cards are painted on off-white, not pure white, and
  // landing exactly on the threshold rounded to 4.48 in practice.
  // 24 steps of 6% is enough to take any starting colour past the threshold.
  for (let i = 0; i < 24 && contrastRatio(hex(), background) < target; i++) {
    r *= 0.94
    g *= 0.94
    b *= 0.94
  }
  return hex()
}

/**
 * Deck definition and card registry.
 *
 * The physical box holds 110 cards, four of which are non-playing reference
 * cards, leaving 106 playing cards. Every number below is asserted by
 * deck.test.ts — if the verified spec corrects a value, the tests say so
 * immediately rather than the error surfacing as strange play three weeks later.
 *
 * Cards are expanded once at module load into a frozen registry. Game state
 * stores only CardId strings; call getCard() to resolve one.
 */
import type {
  ActionKey,
  Card,
  CardId,
  GroupKey,
  MoneyCard,
  PropertyCard,
  RentCard,
  WildCard,
  ActionCard,
} from './types'
import { GROUP_THEME } from './theme'

// ---------------------------------------------------------------------------
// Group definitions
// ---------------------------------------------------------------------------

export interface GroupDef {
  /** Cards required to complete the set. */
  setSize: number
  /** Rent charged for holding 1, 2, 3 ... cards. Length must equal setSize. */
  rent: number[]
  /** Money value printed on each individual property card in this group. */
  bankValue: number
  /** Rail and utility groups cannot take a House or Hotel. */
  buildable: boolean
}

export const GROUPS: Record<GroupKey, GroupDef> = {
  brown: { setSize: 2, rent: [1, 2], bankValue: 1, buildable: true },
  lightBlue: { setSize: 3, rent: [1, 2, 3], bankValue: 1, buildable: true },
  pink: { setSize: 3, rent: [1, 2, 4], bankValue: 2, buildable: true },
  orange: { setSize: 3, rent: [1, 3, 5], bankValue: 2, buildable: true },
  red: { setSize: 3, rent: [2, 3, 6], bankValue: 3, buildable: true },
  yellow: { setSize: 3, rent: [2, 4, 6], bankValue: 3, buildable: true },
  green: { setSize: 3, rent: [2, 4, 7], bankValue: 4, buildable: true },
  darkBlue: { setSize: 2, rent: [3, 8], bankValue: 4, buildable: true },
  rail: { setSize: 4, rent: [1, 2, 3, 4], bankValue: 2, buildable: false },
  utility: { setSize: 2, rent: [1, 2], bankValue: 2, buildable: false },
}

export const GROUP_KEYS = Object.keys(GROUPS) as GroupKey[]

/** Rent added to a completed set by a House and, on top of it, a Hotel. */
export const HOUSE_BONUS = 3
export const HOTEL_BONUS = 4

/** Sets needed to win. */
export const SETS_TO_WIN = 3
/** Cards dealt to each player at setup. */
export const STARTING_HAND = 5
/** Cards drawn at the start of a normal turn. */
export const DRAW_PER_TURN = 2
/** Cards drawn instead when a player starts their turn with no cards. */
export const DRAW_WHEN_EMPTY = 5
/** Plays allowed per turn. */
export const PLAYS_PER_TURN = 3
/** Maximum cards held at end of turn; the excess is discarded. */
export const HAND_LIMIT = 7

// ---------------------------------------------------------------------------
// Card templates
// ---------------------------------------------------------------------------

/** Money denominations and how many of each. 6+5+3+3+2+1 = 20 cards. */
const MONEY: Array<{ value: number; count: number }> = [
  { value: 1, count: 6 },
  { value: 2, count: 5 },
  { value: 3, count: 3 },
  { value: 4, count: 3 },
  { value: 5, count: 2 },
  { value: 10, count: 1 },
]

/**
 * Two-colour property wilds, plus the multi-colour wild.
 * The multi-colour wild has bankValue 0: it can never be banked as money.
 * 1+1+1+2+1+2+1+2 = 11 cards.
 */
const WILDS: Array<{ groups: GroupKey[]; count: number; bankValue: number }> = [
  { groups: ['darkBlue', 'green'], count: 1, bankValue: 4 },
  { groups: ['lightBlue', 'brown'], count: 1, bankValue: 1 },
  { groups: ['lightBlue', 'rail'], count: 1, bankValue: 4 },
  { groups: ['pink', 'orange'], count: 2, bankValue: 2 },
  { groups: ['rail', 'green'], count: 1, bankValue: 4 },
  { groups: ['red', 'yellow'], count: 2, bankValue: 3 },
  { groups: ['utility', 'rail'], count: 1, bankValue: 2 },
  { groups: [...GROUP_KEYS], count: 2, bankValue: 0 },
]

/** Rent cards. 2+2+2+2+2 colour-pair + 3 wild = 13 cards. */
const RENTS: Array<{ groups: GroupKey[]; count: number; bankValue: number }> = [
  { groups: ['darkBlue', 'green'], count: 2, bankValue: 1 },
  { groups: ['red', 'yellow'], count: 2, bankValue: 1 },
  { groups: ['pink', 'orange'], count: 2, bankValue: 1 },
  { groups: ['lightBlue', 'brown'], count: 2, bankValue: 1 },
  { groups: ['rail', 'utility'], count: 2, bankValue: 1 },
  { groups: [...GROUP_KEYS], count: 3, bankValue: 3 },
]

/** Action cards. 10+3+3+2+3+3+3+2+3+2 = 34 cards. */
const ACTIONS: Array<{ action: ActionKey; count: number; bankValue: number }> = [
  { action: 'passGo', count: 10, bankValue: 1 },
  { action: 'slyDeal', count: 3, bankValue: 3 },
  { action: 'forcedDeal', count: 3, bankValue: 3 },
  { action: 'dealBreaker', count: 2, bankValue: 5 },
  { action: 'debtCollector', count: 3, bankValue: 3 },
  { action: 'birthday', count: 3, bankValue: 2 },
  { action: 'justSayNo', count: 3, bankValue: 4 },
  { action: 'doubleRent', count: 2, bankValue: 1 },
  { action: 'house', count: 3, bankValue: 3 },
  { action: 'hotel', count: 2, bankValue: 4 },
]

export const TOTAL_PLAYING_CARDS = 106

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

function buildDeck(): Card[] {
  const cards: Card[] = []

  for (const { value, count } of MONEY) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: `money-${value}-${i}`, kind: 'money', bankValue: value } satisfies MoneyCard)
    }
  }

  for (const group of GROUP_KEYS) {
    const def = GROUPS[group]
    const names = GROUP_THEME[group].cards
    for (let i = 0; i < def.setSize; i++) {
      cards.push({
        id: `prop-${group}-${i}`,
        kind: 'property',
        bankValue: def.bankValue,
        group,
        name: names[i],
      } satisfies PropertyCard)
    }
  }

  for (const { groups, count, bankValue } of WILDS) {
    const isMultiWild = groups.length === GROUP_KEYS.length
    const tag = isMultiWild ? 'any' : groups.join('+')
    for (let i = 0; i < count; i++) {
      cards.push({
        id: `wild-${tag}-${i}`,
        kind: 'wild',
        bankValue,
        groups: [...groups],
        isMultiWild,
      } satisfies WildCard)
    }
  }

  for (const { groups, count, bankValue } of RENTS) {
    const isWildRent = groups.length === GROUP_KEYS.length
    const tag = isWildRent ? 'any' : groups.join('+')
    for (let i = 0; i < count; i++) {
      cards.push({
        id: `rent-${tag}-${i}`,
        kind: 'rent',
        bankValue,
        groups: [...groups],
        isWildRent,
      } satisfies RentCard)
    }
  }

  for (const { action, count, bankValue } of ACTIONS) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: `act-${action}-${i}`, kind: 'action', bankValue, action } satisfies ActionCard)
    }
  }

  return cards
}

export const DECK: readonly Card[] = Object.freeze(buildDeck())

const REGISTRY: Readonly<Record<CardId, Card>> = Object.freeze(
  Object.fromEntries(DECK.map((c) => [c.id, c])),
)

/** Resolve a card id. Throws on an unknown id — that always indicates a bug. */
export function getCard(id: CardId): Card {
  const card = REGISTRY[id]
  if (!card) throw new Error(`Unknown card id: ${id}`)
  return card
}

export function getCards(ids: readonly CardId[]): Card[] {
  return ids.map(getCard)
}

/** All card ids, in deck definition order. Shuffle before dealing. */
export function allCardIds(): CardId[] {
  return DECK.map((c) => c.id)
}

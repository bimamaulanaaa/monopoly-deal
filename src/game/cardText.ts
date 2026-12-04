/**
 * Names and descriptions for the action cards.
 *
 * Kept in one place because the same wording appears in the rules sheet and in
 * a card's own detail view — if those two ever disagreed, one of them would be
 * teaching the player something false.
 */
import { HOTEL_BONUS, HOUSE_BONUS, PLAYS_PER_TURN } from './deck'
import type { ActionKey } from './types'

/** The name printed on the card face. */
export const ACTION_LABELS: Record<ActionKey, string> = {
  passGo: 'Pass Go',
  debtCollector: 'Debt Collector',
  birthday: "It's My Birthday",
  slyDeal: 'Sly Deal',
  forcedDeal: 'Forced Deal',
  dealBreaker: 'Deal Breaker',
  doubleRent: 'Double The Rent',
  justSayNo: 'Just Say No!',
  house: 'House',
  hotel: 'Hotel',
}

/** Fuller wording than a card face has room for. */
export const ACTION_DETAIL: Record<ActionKey, string> = {
  passGo: 'Draw 2 extra cards straight away. The most reliable card in the deck.',
  debtCollector: 'Pick one opponent; they owe you $5M.',
  birthday: 'Every opponent owes you $2M.',
  slyDeal: 'Steal one property card. It cannot come from a completed set.',
  forcedDeal:
    'Swap one of your property cards for one of theirs. Neither card may be in a completed set.',
  dealBreaker:
    'Take an entire completed set, buildings included. The strongest card in the game.',
  doubleRent: `Played together with a rent card to double the amount. It uses a second play, so rent plus a double costs 2 of your ${PLAYS_PER_TURN}.`,
  justSayNo:
    'Cancels an action played against you. Someone can cancel your cancel with their own.',
  house: `Adds $${HOUSE_BONUS}M to the rent of one completed set. Not on railroads or utilities.`,
  hotel: `Adds another $${HOTEL_BONUS}M on top, but the set must already have a house.`,
}

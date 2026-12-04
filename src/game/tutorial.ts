/**
 * A guided first game.
 *
 * Reading rules teaches less than doing the thing once, so this walks a player
 * through a real game on the real engine — no special-cased fake board. What
 * makes it reliable is the deal: the opening hand is STACKED rather than
 * shuffled, so the card each step asks for is always there. Nothing here
 * bypasses the rules; every step is completed by making an ordinary move.
 *
 * Each step owns its completion test, so the tutorial advances because the
 * player actually did the thing, not because they tapped "next".
 */
import type { CardId, GameState, PlayerId } from './types'
import type { PlayerView } from './view'
import { createGame } from './state'

export interface TutorialStep {
  /** Short instruction, in the imperative. */
  title: string
  /** Why this matters — one sentence, no lecture. */
  body: string
  /** Where to point the player's attention. */
  focus?: 'hand' | 'board' | 'bank' | 'deck' | 'endTurn' | 'opponent'
  /** True once the player has done it. */
  done: (view: PlayerView) => boolean
}

/** The cards the tutorial guarantees in the learner's opening hand. */
export const TUTORIAL_HAND: CardId[] = [
  'prop-brown-0', // a property to place
  'prop-brown-1', // the card that completes that set
  'money-5-0', // something obvious to bank
  'act-passGo-0', // an action with no target
  'rent-lightBlue+brown-0', // rent for the set they just built
]

export const TUTORIAL_SEED = 'tutorial-v1'

/**
 * A game whose opening hand is fixed.
 *
 * Cards are pulled out of wherever the shuffle put them and placed in the
 * learner's hand, which keeps the deck honest: still 106 cards, none
 * duplicated, none invented.
 */
export function createTutorialGame(yourName: string, botName = 'Ace'): GameState {
  const state = createGame(
    [
      { id: 'p1', name: yourName.trim() || 'You' },
      { id: 'p2', name: botName },
    ],
    TUTORIAL_SEED,
  )

  const learner = state.players[0]
  for (const card of TUTORIAL_HAND) {
    const inDeck = state.drawPile.indexOf(card)
    if (inDeck !== -1) state.drawPile.splice(inDeck, 1)
    for (const p of state.players) {
      const inHand = p.hand.indexOf(card)
      if (inHand !== -1) p.hand.splice(inHand, 1)
    }
  }
  // Whatever the learner was dealt goes back to the bottom of the deck, so the
  // count stays right and the hand is exactly the scripted five.
  state.drawPile.push(...learner.hand)
  learner.hand = [...TUTORIAL_HAND]

  return state
}

const boardCount = (v: PlayerView) => v.you.board.reduce((n, s) => n + s.cards.length, 0)

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: 'Draw your two cards',
    body: 'Every turn starts with a draw. Tap the big button at the bottom.',
    focus: 'deck',
    done: (v) => v.hasDrawn,
  },
  {
    title: 'Put a property on your board',
    body: 'Tap a card in your hand to see what it can do, then play it into its colour. Collecting sets is the only way to win.',
    focus: 'hand',
    done: (v) => boardCount(v) >= 1,
  },
  {
    title: 'Finish the set',
    body: 'Dockside only needs two cards. Play the second one and the set is complete — and a complete set cannot be stolen by Sly Deal.',
    focus: 'hand',
    done: (v) => v.you.completedSets >= 1,
  },
  {
    title: 'End your turn',
    body: 'You get three plays a turn. You have used them — hand over to Ace.',
    focus: 'endTurn',
    done: (v) => !v.isYourTurn || v.hasDrawn === false,
  },
  {
    title: 'Watch Ace, then draw again',
    body: 'Ace plays the same rules you do. When the turn comes back, draw and keep building.',
    focus: 'deck',
    done: (v) => v.isYourTurn && v.hasDrawn,
  },
  {
    title: 'Charge rent for your set',
    body: 'Tap your Rent card and charge Dockside. The amount comes from the rent table printed on the property.',
    focus: 'hand',
    done: (v) => v.you.bankTotal > 0 || v.opponents.some((o) => o.bankTotal === 0 && o.board.length === 0),
  },
  {
    title: "That's the whole game",
    body: 'Collect three complete sets before anyone else. Money and action cards only exist to get you there — or to stop someone else.',
    done: () => false, // the last card; the player closes it
  },
]

/** Index of the first step the player has not finished yet. */
export function stepIndexFor(view: PlayerView, from = 0): number {
  let i = from
  while (i < TUTORIAL_STEPS.length - 1 && TUTORIAL_STEPS[i].done(view)) i++
  return i
}

/** Who the learner is in a tutorial game. */
export const LEARNER_ID: PlayerId = 'p1'

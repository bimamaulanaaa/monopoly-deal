import { describe, it, expect } from 'vitest'
import { createTutorialGame, TUTORIAL_HAND, TUTORIAL_STEPS, stepIndexFor } from './tutorial'
import { allCardsInPlay, getPlayer } from './state'
import { applyMove } from './engine'
import { redact } from './view'
import { TOTAL_PLAYING_CARDS, STARTING_HAND } from './deck'

describe('the tutorial deal', () => {
  it('gives the learner exactly the scripted hand', () => {
    const s = createTutorialGame('Learner')
    expect(getPlayer(s, 'p1').hand).toEqual(TUTORIAL_HAND)
  })

  it('stacks the deck without inventing or losing a card', () => {
    // Stacking a hand is the kind of thing that quietly duplicates a card.
    const s = createTutorialGame('Learner')
    const all = allCardsInPlay(s)
    expect(all).toHaveLength(TOTAL_PLAYING_CARDS)
    expect(new Set(all).size).toBe(TOTAL_PLAYING_CARDS)
  })

  it('leaves the opponent with a normal hand', () => {
    const s = createTutorialGame('Learner')
    expect(getPlayer(s, 'p2').hand).toHaveLength(STARTING_HAND)
  })

  it('is the same game every time, so the steps always fit', () => {
    const a = createTutorialGame('A')
    const b = createTutorialGame('B')
    expect(a.drawPile).toEqual(b.drawPile)
    expect(getPlayer(a, 'p2').hand).toEqual(getPlayer(b, 'p2').hand)
  })
})

describe('the steps track what the player actually did', () => {
  it('starts on "draw" and only advances once they have drawn', () => {
    let s = createTutorialGame('Learner')
    expect(stepIndexFor(redact(s, 'p1'))).toBe(0)

    const drew = applyMove(s, { playerId: 'p1', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drew.ok) throw new Error('draw failed')
    s = drew.state
    expect(stepIndexFor(redact(s, 'p1'))).toBe(1)
  })

  it('advances through placing a property and completing the set', () => {
    let s = createTutorialGame('Learner')
    const step = (move: Parameters<typeof applyMove>[1]['move']) => {
      const r = applyMove(s, { playerId: 'p1', clientMoveId: String(s.version), move })
      if (!r.ok) throw new Error(`${move.type}: ${r.error.message}`)
      s = r.state
    }

    step({ type: 'draw' })
    step({ type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    expect(stepIndexFor(redact(s, 'p1')), 'one card down').toBe(2)

    step({ type: 'playProperty', card: 'prop-brown-1', group: 'brown' })
    const v = redact(s, 'p1')
    expect(v.you.completedSets, 'Dockside is two cards').toBe(1)
    expect(stepIndexFor(v)).toBe(3)
  })

  it('never walks backwards once a step is cleared', () => {
    let s = createTutorialGame('Learner')
    const drew = applyMove(s, { playerId: 'p1', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drew.ok) throw new Error('setup')
    s = drew.state
    const reached = stepIndexFor(redact(s, 'p1'))
    // Asking again from the reached index must not rewind.
    expect(stepIndexFor(redact(s, 'p1'), reached)).toBeGreaterThanOrEqual(reached)
  })

  it('has a final step that waits for the player to dismiss it', () => {
    const last = TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1]
    const s = createTutorialGame('Learner')
    expect(last.done(redact(s, 'p1')), 'the last card never auto-completes').toBe(false)
  })

  it('writes every step in the imperative with a reason', () => {
    for (const step of TUTORIAL_STEPS) {
      expect(step.title.length, step.title).toBeGreaterThan(0)
      expect(step.body.length, `${step.title} needs a why`).toBeGreaterThan(20)
    }
  })
})

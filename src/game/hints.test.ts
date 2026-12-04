import { describe, it, expect } from 'vitest'
import { createGame, getPlayer } from './state'
import { applyMove } from './engine'
import {
  dropZonesFor,
  dropZonesForView,
  legalGroupsFor,
  resolveBoardDrop,
  resolveBoardDropView,
} from './hints'
import { redact } from './view'
import type { GameState, CardId, PlayerId } from './types'

const P = [
  { id: 'p1', name: 'Ana' },
  { id: 'p2', name: 'Bo' },
]

function ready(hand: CardId[]): GameState {
  let s = createGame(P, 'hints-seed')
  const p1 = getPlayer(s, 'p1')
  // Move the wanted cards into hand, keeping every card accounted for.
  for (const card of hand) {
    const di = s.drawPile.indexOf(card)
    if (di !== -1) s.drawPile.splice(di, 1)
    for (const p of s.players) {
      const hi = p.hand.indexOf(card)
      if (hi !== -1) p.hand.splice(hi, 1)
    }
    p1.hand.push(card)
  }
  const r = applyMove(s, { playerId: 'p1', clientMoveId: 'd', move: { type: 'draw' } })
  if (!r.ok) throw new Error('draw failed')
  return r.state
}

const zones = (s: GameState, card: CardId, who: PlayerId = 'p1') => [...dropZonesFor(s, who, card)].sort()

describe('drop zones', () => {
  it('offers bank and its own group for a plain property', () => {
    const s = ready(['prop-green-0'])
    expect(zones(s, 'prop-green-0')).toEqual(['bank', 'board', 'group:green'])
  })

  it('offers both colours for a two-colour wild', () => {
    const s = ready(['wild-red+yellow-0'])
    expect(zones(s, 'wild-red+yellow-0')).toEqual(['bank', 'board', 'group:red', 'group:yellow'])
  })

  it('offers no group for a multi wild with an empty board, and never the bank', () => {
    const s = ready(['wild-any-0'])
    // The multi wild cannot be banked and has no group to join yet.
    expect(zones(s, 'wild-any-0')).toEqual([])
  })

  it('offers only groups already held for a multi wild', () => {
    let s = ready(['prop-green-0', 'wild-any-0'])
    const r = applyMove(s, {
      playerId: 'p1',
      clientMoveId: 'x',
      move: { type: 'playProperty', card: 'prop-green-0', group: 'green' },
    })
    if (!r.ok) throw new Error('setup failed')
    expect(zones(r.state, 'wild-any-0')).toEqual(['board', 'group:green'])
  })

  it('offers the table for an aimed action card', () => {
    const s = ready(['act-slyDeal-0'])
    expect(zones(s, 'act-slyDeal-0')).toEqual(['bank', 'table'])
  })

  it('never offers the table for Just Say No or Double The Rent', () => {
    const s = ready(['act-justSayNo-0', 'act-doubleRent-0'])
    expect(zones(s, 'act-justSayNo-0')).toEqual(['bank'])
    expect(zones(s, 'act-doubleRent-0')).toEqual(['bank'])
  })

  it('offers the table for a rent card only once the group is owned', () => {
    let s = ready(['rent-lightBlue+brown-0', 'prop-brown-0'])
    expect(zones(s, 'rent-lightBlue+brown-0')).toEqual(['bank'])
    const r = applyMove(s, {
      playerId: 'p1',
      clientMoveId: 'x',
      move: { type: 'playProperty', card: 'prop-brown-0', group: 'brown' },
    })
    if (!r.ok) throw new Error('setup failed')
    expect(zones(r.state, 'rent-lightBlue+brown-0')).toEqual(['bank', 'table'])
  })

  it('offers a house only on a completed buildable set', () => {
    let s = ready(['act-house-0', 'prop-brown-0', 'prop-brown-1'])
    expect(zones(s, 'act-house-0')).toEqual(['bank'])
    for (const card of ['prop-brown-0', 'prop-brown-1'] as CardId[]) {
      const r = applyMove(s, { playerId: 'p1', clientMoveId: card, move: { type: 'playProperty', card, group: 'brown' } })
      if (!r.ok) throw new Error('setup failed')
      s = r.state
    }
    expect(zones(s, 'act-house-0')).toEqual(['bank', 'board', 'group:brown'])
  })

  it('offers nothing before the draw', () => {
    const s = createGame(P, 'hints-seed')
    expect([...dropZonesFor(s, 'p1', s.players[0].hand[0])]).toEqual([])
  })

  it('offers nothing to the player whose turn it is not', () => {
    const s = ready(['prop-green-0'])
    expect(zones(s, 'prop-green-0', 'p2')).toEqual([])
  })

  it('offers nothing once the plays are spent', () => {
    const s = ready(['prop-green-0'])
    expect(zones({ ...s, playsRemaining: 0 }, 'prop-green-0')).toEqual([])
  })

  it('offers nothing while the table waits on a response', () => {
    const s = ready(['prop-green-0'])
    const blocked: GameState = {
      ...s,
      pending: { type: 'discard', id: 'x', deadline: null, player: 'p1', count: 1 },
    }
    expect(zones(blocked, 'prop-green-0')).toEqual([])
  })

  it('offers nothing for a card the player does not hold', () => {
    const s = ready(['prop-green-0'])
    expect(zones(s, 'prop-green-1')).toEqual([])
  })
})

describe('resolving a drop on the board', () => {
  it('picks the only legal group without asking', () => {
    const s = ready(['prop-green-0'])
    expect(resolveBoardDrop(s, 'p1', 'prop-green-0')).toEqual({ group: 'green' })
  })

  it('asks when a wild could go to either colour', () => {
    const s = ready(['wild-red+yellow-0'])
    expect(resolveBoardDrop(s, 'p1', 'wild-red+yellow-0')).toEqual({ ambiguous: ['red', 'yellow'] })
  })

  it('returns null when there is nowhere to put it', () => {
    const s = ready(['act-slyDeal-0'])
    expect(resolveBoardDrop(s, 'p1', 'act-slyDeal-0')).toBeNull()
  })
})

describe('legalGroupsFor', () => {
  it('is empty for money', () => {
    const s = ready(['money-5-0'])
    expect(legalGroupsFor(s, 'p1', 'money-5-0')).toEqual([])
  })
})

describe('server and client adapters agree', () => {
  // The server plans from GameState and the browser plans from PlayerView.
  // If these two ever disagree, players get offered moves the engine rejects.
  const scenarios: Array<{ name: string; hand: CardId[]; probe: CardId }> = [
    { name: 'plain property', hand: ['prop-green-0'], probe: 'prop-green-0' },
    { name: 'two-colour wild', hand: ['wild-red+yellow-0'], probe: 'wild-red+yellow-0' },
    { name: 'multi wild, empty board', hand: ['wild-any-0'], probe: 'wild-any-0' },
    { name: 'aimed action', hand: ['act-slyDeal-0'], probe: 'act-slyDeal-0' },
    { name: 'just say no', hand: ['act-justSayNo-0'], probe: 'act-justSayNo-0' },
    { name: 'double rent', hand: ['act-doubleRent-0'], probe: 'act-doubleRent-0' },
    { name: 'rent with no property', hand: ['rent-lightBlue+brown-0'], probe: 'rent-lightBlue+brown-0' },
    { name: 'money', hand: ['money-5-0'], probe: 'money-5-0' },
    { name: 'house with no set', hand: ['act-house-0'], probe: 'act-house-0' },
  ]

  for (const { name, hand, probe } of scenarios) {
    it(`agrees on ${name}`, () => {
      const s = ready(hand)
      const view = redact(s, 'p1')
      expect([...dropZonesForView(view, probe)].sort()).toEqual([...dropZonesFor(s, 'p1', probe)].sort())
      expect(resolveBoardDropView(view, probe)).toEqual(resolveBoardDrop(s, 'p1', probe))
    })
  }

  it('agrees once property is on the board', () => {
    let s = ready(['prop-green-0', 'wild-any-0', 'act-house-0'])
    const r = applyMove(s, {
      playerId: 'p1',
      clientMoveId: 'x',
      move: { type: 'playProperty', card: 'prop-green-0', group: 'green' },
    })
    if (!r.ok) throw new Error('setup failed')
    s = r.state
    const view = redact(s, 'p1')
    for (const probe of ['wild-any-0', 'act-house-0'] as CardId[]) {
      expect([...dropZonesForView(view, probe)].sort(), probe).toEqual(
        [...dropZonesFor(s, 'p1', probe)].sort(),
      )
    }
  })

  it('agrees that a non-actor can do nothing', () => {
    const s = ready(['prop-green-0'])
    const p2view = redact(s, 'p2')
    expect([...dropZonesForView(p2view, 'prop-green-0')]).toEqual([])
  })
})

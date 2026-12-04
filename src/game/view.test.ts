import { describe, it, expect } from 'vitest'
import { createGame, getPlayer } from './state'
import { applyMove } from './engine'
import { redact, seatsOf, seatById, nameInView, payableCardsInView } from './view'
import type { CardId, GameState } from './types'
import { seedToState, shuffle } from './rng'
import { allCardIds } from './deck'

const P = [
  { id: 'p1', name: 'Ana' },
  { id: 'p2', name: 'Bo' },
  { id: 'p3', name: 'Cy' },
]

/** Drive a game forward a bit so state is messy rather than pristine. */
function played(seed = 'view-seed'): GameState {
  let s = createGame(P, seed)
  const step = (playerId: string, move: Parameters<typeof applyMove>[1]['move']) => {
    const r = applyMove(s, { playerId, clientMoveId: `${playerId}-${s.version}`, move })
    if (r.ok) s = r.state
  }
  step('p1', { type: 'draw' })
  step('p1', { type: 'bank', card: getPlayer(s, 'p1').hand.find((c) => c.startsWith('money-')) ?? getPlayer(s, 'p1').hand[0] })
  step('p1', { type: 'endTurn' })
  step('p2', { type: 'draw' })
  return s
}

describe('redaction: the field classification must be deliberate', () => {
  /**
   * If GameState gains a field, this fails until someone decides whether it is
   * public or secret and updates redact() plus this list. That is the entire
   * point: a new secret must not reach clients just because nobody looked.
   */
  it('has exactly the known set of GameState fields', () => {
    const s = createGame(P, 'keys')
    expect(Object.keys(s).sort()).toEqual(
      [
        'discardPile',
        'drawPile',
        'hasDrawn',
        'log',
        'logSeq',
        'order',
        'pending',
        'phase',
        'players',
        'playsRemaining',
        'rngState',
        'turnIndex',
        'version',
        'winner',
      ].sort(),
    )
  })

  it('has exactly the known set of PlayerState fields', () => {
    const s = createGame(P, 'keys')
    expect(Object.keys(s.players[0]).sort()).toEqual(
      ['bank', 'board', 'connected', 'forfeited', 'hand', 'id', 'name'].sort(),
    )
  })
})

describe('redaction: secrets never cross the wire', () => {
  it('leaks no opponent card id, for any viewer', () => {
    const s = played()
    for (const viewer of ['p1', 'p2', 'p3']) {
      const json = JSON.stringify(redact(s, viewer))
      for (const p of s.players) {
        if (p.id === viewer) continue
        for (const card of p.hand) {
          expect(json.includes(card), `${viewer} view leaked ${p.id}'s ${card}`).toBe(false)
        }
      }
    }
  })

  it('leaks no draw pile card id', () => {
    const s = played()
    const json = JSON.stringify(redact(s, 'p1'))
    // The deck is the single most valuable secret: knowing the order is knowing
    // every future draw.
    for (const card of s.drawPile) {
      expect(json.includes(card), `view leaked deck card ${card}`).toBe(false)
    }
  })

  it('leaks neither the rng state nor the raw seed while the game is live', () => {
    const seed = 'super-secret-seed-value'
    let s = createGame(P, seed)
    const json = JSON.stringify(redact(s, 'p1', { seedReveal: seed, seedCommit: 'abc' }))
    expect(json.includes(s.rngState)).toBe(false)
    expect(json.includes(seed)).toBe(false)
  })

  it('reveals the seed only once the game is finished', () => {
    const seed = 'reveal-me'
    const s = createGame(P, seed)
    expect(redact(s, 'p1', { seedReveal: seed }).seedReveal).toBeNull()
    const done: GameState = { ...s, phase: 'finished', winner: 'p1' }
    expect(redact(done, 'p1', { seedReveal: seed }).seedReveal).toBe(seed)
  })

  it('replaces opponent hands with counts only', () => {
    const s = played()
    const v = redact(s, 'p1')
    for (const o of v.opponents) {
      expect(o.handCount).toBe(getPlayer(s, o.id).hand.length)
      expect((o as unknown as { hand?: CardId[] }).hand).toBeUndefined()
    }
  })

  it('gives the viewer their own hand in full', () => {
    const s = played()
    const v = redact(s, 'p2')
    expect(v.you.hand).toEqual(getPlayer(s, 'p2').hand)
  })

  it('reports the deck as a count, not a list', () => {
    const s = played()
    const v = redact(s, 'p1')
    expect(v.deckCount).toBe(s.drawPile.length)
    expect((v as unknown as { drawPile?: unknown }).drawPile).toBeUndefined()
  })

  it('refuses to build a view for a stranger', () => {
    const s = played()
    expect(() => redact(s, 'nobody')).toThrow(/unknown player/i)
  })
})

describe('redaction: the public parts really are public', () => {
  it('shows every rival bank and board, since those are face up', () => {
    const s = played()
    const v = redact(s, 'p1')
    for (const o of v.opponents) {
      expect(o.bank).toEqual(getPlayer(s, o.id).bank)
      expect(o.board.map((b) => b.group)).toEqual(getPlayer(s, o.id).board.map((b) => b.group))
    }
  })

  it('shows the top of the discard pile', () => {
    const s = played()
    const v = redact(s, 'p1')
    expect(v.discardTop).toBe(s.discardPile[s.discardPile.length - 1] ?? null)
  })

  it('marks whose turn it is from the viewer point of view', () => {
    const s = createGame(P, 'turn')
    expect(redact(s, 'p1').isYourTurn).toBe(true)
    expect(redact(s, 'p2').isYourTurn).toBe(false)
  })
})

describe('view helpers', () => {
  it('lists seats in turn order, including the viewer', () => {
    const s = played()
    const v = redact(s, 'p2')
    expect(seatsOf(v).map((x) => x.id)).toEqual(['p1', 'p2', 'p3'])
  })

  it('finds any seat by id and names it', () => {
    const s = played()
    const v = redact(s, 'p2')
    expect(seatById(v, 'p3')?.name).toBe('Cy')
    expect(seatById(v, 'p2')?.name).toBe('Bo')
    expect(nameInView(v, 'p1')).toBe('Ana')
    expect(nameInView(v, null)).toBe('someone')
    expect(nameInView(v, 'ghost')).toBe('someone')
  })

  it('counts bank plus board as payable, never the hand', () => {
    const s = played()
    const v = redact(s, 'p1')
    const payable = payableCardsInView(v.you)
    for (const card of v.you.hand) {
      expect(payable.includes(card), 'a card in hand must never be payable').toBe(false)
    }
    expect(payable).toEqual(expect.arrayContaining(v.you.bank))
  })
})

describe('commit and reveal', () => {
  it('lets anyone reproduce the deal from the revealed seed', () => {
    const seed = 'verifiable-deal'
    const s = createGame(P, seed)
    // Replay the shuffle exactly as the server did.
    const [deck] = shuffle(allCardIds(), seedToState(seed))
    expect(deck.slice(0, 5)).toEqual(getPlayer(s, 'p1').hand)
    expect(deck.slice(5, 10)).toEqual(getPlayer(s, 'p2').hand)
    expect(deck.slice(10, 15)).toEqual(getPlayer(s, 'p3').hand)
  })
})

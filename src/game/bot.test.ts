import { describe, it, expect } from 'vitest'
import { createGame, allCardsInPlay, getPlayer } from './state'
import { applyMove } from './engine'
import { redact } from './view'
import { botMove } from './bot'
import { TOTAL_PLAYING_CARDS, getCard } from './deck'
import type { GameState, PlayerId } from './types'

const P = [
  { id: 'p1', name: 'Ana' },
  { id: 'p2', name: 'Bo' },
  { id: 'p3', name: 'Cy' },
]

/** Whoever the table is waiting on: a pending response outranks the turn. */
function actorOf(s: GameState): PlayerId | null {
  if (s.phase !== 'playing') return null
  const p = s.pending
  if (p) {
    if (p.type === 'discard') return p.player
    if (p.type === 'justSayNo') return p.respondent
    const open = p.debts.find((d) => !d.settled)
    if (open) return open.jsnChain.length % 2 === 1 ? open.creditor : open.debtor
  }
  return s.order[s.turnIndex] ?? null
}

/** Run a game entirely between bots. Returns the final state and a move count. */
function playOut(seed: string, maxMoves = 4000) {
  let s = createGame(P, seed)
  let moves = 0
  const seen: string[] = []

  while (s.phase === 'playing' && moves < maxMoves) {
    const actor = actorOf(s)
    if (!actor) break

    const move = botMove(redact(s, actor), 'normal')
    if (!move) break

    const r = applyMove(s, { playerId: actor, clientMoveId: `m${moves}`, move })
    if (!r.ok) {
      throw new Error(
        `bot produced an illegal move at ${moves}: ${move.type} -> ${r.error.code} ${r.error.message}`,
      )
    }
    s = r.state
    moves++
    seen.push(move.type)

    // The invariant that catches almost everything.
    const all = allCardsInPlay(s)
    if (new Set(all).size !== TOTAL_PLAYING_CARDS) {
      throw new Error(`card conservation broke after ${moves} moves (${move.type})`)
    }
  }
  return { state: s, moves, seen }
}

describe('the bot plays legally', () => {
  it('never proposes a move the engine rejects, across many seeds', () => {
    // Any illegal proposal throws inside playOut, so reaching the end is the
    // assertion. Several seeds so this is not one lucky deal.
    for (const seed of ['bot-a', 'bot-b', 'bot-c', 'bot-d', 'bot-e']) {
      expect(() => playOut(seed), seed).not.toThrow()
    }
  })

  it('never creates or loses a card', () => {
    const { state } = playOut('conservation')
    const all = allCardsInPlay(state)
    expect(all).toHaveLength(TOTAL_PLAYING_CARDS)
    expect(new Set(all).size).toBe(TOTAL_PLAYING_CARDS)
  })

  it('finishes the game rather than stalling', () => {
    // A greedy policy that never banks or never ends its turn would spin here.
    const { state, moves } = playOut('finishes')
    expect(state.phase, `still playing after ${moves} moves`).toBe('finished')
    expect(state.winner).not.toBeNull()
  })

  it('reaches a result on every seed it is given', () => {
    const results = ['s1', 's2', 's3', 's4', 's5', 's6'].map((seed) => playOut(seed))
    for (const r of results) {
      expect(r.state.phase, `seed stalled after ${r.moves} moves`).toBe('finished')
    }
    // Sanity: a real game is not over in five moves.
    for (const r of results) expect(r.moves).toBeGreaterThan(20)
  })
})

describe('the bot makes sensible choices', () => {
  const view = (s: GameState, id: PlayerId) => redact(s, id)

  it('draws before anything else', () => {
    const s = createGame(P, 'draw-first')
    expect(botMove(view(s, 'p1'))?.type).toBe('draw')
  })

  it('completes a set when it can', () => {
    let s = createGame(P, 'complete')
    const p1 = getPlayer(s, 'p1')
    // One card short of Dockside, holding the card that finishes it.
    for (const id of ['prop-brown-0', 'prop-brown-1']) {
      const di = s.drawPile.indexOf(id)
      if (di !== -1) s.drawPile.splice(di, 1)
      for (const p of s.players) {
        const hi = p.hand.indexOf(id)
        if (hi !== -1) p.hand.splice(hi, 1)
      }
    }
    p1.board.push({ group: 'brown', cards: ['prop-brown-0'], house: null, hotel: null })
    p1.hand.push('prop-brown-1')

    const drawn = applyMove(s, { playerId: 'p1', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drawn.ok) throw new Error('setup')
    s = drawn.state

    const move = botMove(view(s, 'p1'))
    expect(move).toEqual({ type: 'playProperty', card: 'prop-brown-1', group: 'brown' })
  })

  it('spends a Just Say No on a Deal Breaker', () => {
    let s = createGame(P, 'defend')
    const p1 = getPlayer(s, 'p1')
    const p2 = getPlayer(s, 'p2')
    p1.hand.push('act-justSayNo-0')
    p2.hand.push('act-dealBreaker-0')
    p1.board.push({
      group: 'brown',
      cards: ['prop-brown-0', 'prop-brown-1'],
      house: null,
      hotel: null,
    })

    // p2 takes their turn and breaks the set.
    s = { ...s, turnIndex: s.order.indexOf('p2') }
    const drew = applyMove(s, { playerId: 'p2', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drew.ok) throw new Error('setup draw')
    const hit = applyMove(drew.state, {
      playerId: 'p2',
      clientMoveId: 'x',
      move: { type: 'dealBreaker', card: 'act-dealBreaker-0', target: 'p1', group: 'brown' },
    })
    if (!hit.ok) throw new Error('setup deal breaker: ' + hit.error.message)

    const move = botMove(view(hit.state, 'p1'))
    expect(move, 'a whole set is worth the defence').toEqual({
      type: 'justSayNo',
      card: 'act-justSayNo-0',
    })
  })

  it('does not waste a Just Say No on a $2M birthday', () => {
    let s = createGame(P, 'cheap-attack')
    getPlayer(s, 'p1').hand.push('act-justSayNo-0')
    getPlayer(s, 'p1').bank.push('money-5-0')
    const p2 = getPlayer(s, 'p2')
    p2.hand.push('act-birthday-0')

    s = { ...s, turnIndex: s.order.indexOf('p2') }
    const drew = applyMove(s, { playerId: 'p2', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drew.ok) throw new Error('setup')
    const hit = applyMove(drew.state, {
      playerId: 'p2',
      clientMoveId: 'b',
      move: { type: 'birthday', card: 'act-birthday-0' },
    })
    if (!hit.ok) throw new Error('setup birthday')

    const move = botMove(view(hit.state, 'p1'))
    expect(move?.type, 'a $2M bill is cheaper than the card').toBe('pay')
  })

  it('pays without wildly overpaying', () => {
    let s = createGame(P, 'payment')
    const p1 = getPlayer(s, 'p1')
    // A $10M note and small change; a $5M debt should not eat the big note.
    for (const id of ['money-10-0', 'money-3-0', 'money-2-0']) {
      const di = s.drawPile.indexOf(id)
      if (di !== -1) s.drawPile.splice(di, 1)
      p1.bank.push(id)
    }
    const p2 = getPlayer(s, 'p2')
    p2.hand.push('act-debtCollector-0')

    s = { ...s, turnIndex: s.order.indexOf('p2') }
    const drew = applyMove(s, { playerId: 'p2', clientMoveId: 'd', move: { type: 'draw' } })
    if (!drew.ok) throw new Error('setup')
    const hit = applyMove(drew.state, {
      playerId: 'p2',
      clientMoveId: 'c',
      move: { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p1' },
    })
    if (!hit.ok) throw new Error('setup charge')

    // Holding a Just Say No makes the engine offer the refusal first, and
    // declining is itself a justSayNo move carrying a null card.
    let s2 = hit.state
    const first = botMove(view(s2, 'p1'))
    expect(first, 'plenty of cash, so the defence is not worth spending').toEqual({
      type: 'justSayNo',
      card: null,
    })
    const declined = applyMove(s2, { playerId: 'p1', clientMoveId: 'n', move: first! })
    if (!declined.ok) throw new Error('decline failed: ' + declined.error.message)
    s2 = declined.state

    const move = botMove(view(s2, 'p1'))
    expect(move?.type).toBe('pay')
    if (move?.type !== 'pay') return
    expect(move.cards, 'the $10M note is not the cheapest way to pay $5M').not.toContain('money-10-0')
    const paid = move.cards.reduce((sum, id) => sum + getCard(id).bankValue, 0)
    expect(paid, 'covers the debt').toBeGreaterThanOrEqual(5)
    expect(paid, 'without a wild overpay').toBeLessThanOrEqual(7)
  })
})

describe('fairness', () => {
  it('is driven by the redacted view, so it cannot see a rival hand', () => {
    // Structural, not behavioural: botMove only ever receives a PlayerView, and
    // a PlayerView carries opponents' hand COUNTS and nothing else. If someone
    // widened the signature to GameState, this stops compiling.
    const s = createGame(P, 'fairness')
    const v = redact(s, 'p1')
    const serialized = JSON.stringify(v)
    for (const rival of ['p2', 'p3']) {
      for (const card of getPlayer(s, rival).hand) {
        expect(serialized.includes(card), `p1's view leaked ${rival}'s ${card}`).toBe(false)
      }
    }
    expect(botMove(v)).not.toBeNull()
  })
})

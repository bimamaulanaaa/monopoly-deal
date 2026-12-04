import { describe, it, expect } from 'vitest'
import { createGame, allCardsInPlay, getPlayer, completedSetCount, bankTotal, rentFor } from './state'
import { applyMove, legalMoveTypes, type MoveResult } from './engine'
import type { Move } from './moves'
import type { GameState, CardId, PlayerId } from './types'
import { GROUPS, GROUP_KEYS, TOTAL_PLAYING_CARDS, getCard } from './deck'

const P = [
  { id: 'p1', name: 'Ana' },
  { id: 'p2', name: 'Bo' },
  { id: 'p3', name: 'Cy' },
]

const game = (n = 2, seed = 'test-seed') => createGame(P.slice(0, n), seed)

/** Force cards into a player's hand for a scenario, keeping the deck honest. */
function rig(state: GameState, playerId: PlayerId, cards: CardId[]): void {
  const player = getPlayer(state, playerId)
  for (const card of cards) {
    // Pull it out of wherever it currently is.
    const di = state.drawPile.indexOf(card)
    if (di !== -1) state.drawPile.splice(di, 1)
    for (const p of state.players) {
      const hi = p.hand.indexOf(card)
      if (hi !== -1) p.hand.splice(hi, 1)
    }
    player.hand.push(card)
  }
}

/** Apply a move and require success, returning the new state. */
function ok(state: GameState, playerId: PlayerId, move: Move): GameState {
  const r = applyMove(state, { playerId, clientMoveId: `m${Math.abs(state.version)}`, move })
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`)
  return r.state
}

function err(state: GameState, playerId: PlayerId, move: Move): Extract<MoveResult, { ok: false }>['error'] {
  const r = applyMove(state, { playerId, clientMoveId: 'x', move })
  if (r.ok) throw new Error('expected failure, but the move succeeded')
  return r.error
}

/** Every card of one group, pulled out of the deck and any hand. */
function fill(state: GameState, group: Parameters<typeof rentFor>[0]['group']): CardId[] {
  const ids = Array.from({ length: GROUPS[group].setSize }, (_, i) => `prop-${group}-${i}`)
  return pullProps(state, ids)
}

/** Current rent for one of p1's groups, read from the engine's own helper. */
function rentOf(state: GameState, group: Parameters<typeof rentFor>[0]['group']): number {
  const stack = getPlayer(state, 'p1').board.find((b) => b.group === group)
  if (!stack) throw new Error(`p1 holds no ${group}`)
  return rentFor(stack)
}

/** THE invariant: cards are never created or destroyed. */
function expectConservation(state: GameState): void {
  const all = allCardsInPlay(state)
  expect(all).toHaveLength(TOTAL_PLAYING_CARDS)
  expect(new Set(all).size).toBe(TOTAL_PLAYING_CARDS)
}

describe('setup', () => {
  it('deals 5 cards each and banks the rest as the deck', () => {
    const s = game(3)
    for (const p of s.players) expect(p.hand).toHaveLength(5)
    expect(s.drawPile).toHaveLength(TOTAL_PLAYING_CARDS - 15)
    expectConservation(s)
  })

  it('rejects too few or too many players', () => {
    expect(() => createGame([P[0]], 's')).toThrow(/2-5 players/)
    const six = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }))
    expect(() => createGame(six, 's')).toThrow(/2-5 players/)
  })

  it('rejects duplicate player ids', () => {
    expect(() => createGame([P[0], P[0]], 's')).toThrow(/Duplicate/)
  })

  it('is reproducible from its seed', () => {
    expect(createGame(P, 'same').players[0].hand).toEqual(createGame(P, 'same').players[0].hand)
    expect(createGame(P, 'a').players[0].hand).not.toEqual(createGame(P, 'b').players[0].hand)
  })
})

describe('immutability', () => {
  it('never mutates the state it was given', () => {
    const s = game()
    const snapshot = JSON.stringify(s)
    ok(s, 'p1', { type: 'draw' })
    expect(JSON.stringify(s)).toBe(snapshot)
  })

  it('bumps version by exactly one per applied move', () => {
    let s = game()
    expect(s.version).toBe(0)
    s = ok(s, 'p1', { type: 'draw' })
    expect(s.version).toBe(1)
  })
})

describe('turn structure', () => {
  it('requires a draw before playing', () => {
    const s = game()
    expect(err(s, 'p1', { type: 'bank', card: s.players[0].hand[0] }).code).toBe('MUST_DRAW_FIRST')
  })

  it('draws 2 normally', () => {
    let s = game()
    s = ok(s, 'p1', { type: 'draw' })
    expect(s.players[0].hand).toHaveLength(7)
    expect(s.playsRemaining).toBe(3)
    expectConservation(s)
  })

  it('draws 5 when the hand is empty', () => {
    const s = game()
    s.drawPile.push(...s.players[0].hand)
    s.players[0].hand = []
    const after = ok(s, 'p1', { type: 'draw' })
    expect(after.players[0].hand).toHaveLength(5)
  })

  it('refuses a second draw', () => {
    const s = ok(game(), 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'draw' }).code).toBe('ALREADY_DREW')
  })

  it('blocks moves from the player whose turn it is not', () => {
    const s = ok(game(), 'p1', { type: 'draw' })
    expect(err(s, 'p2', { type: 'draw' }).code).toBe('NOT_YOUR_TURN')
  })

  it('allows exactly three plays', () => {
    let s = game()
    rig(s, 'p1', ['money-1-0', 'money-1-1', 'money-1-2', 'money-1-3'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'bank', card: 'money-1-0' })
    s = ok(s, 'p1', { type: 'bank', card: 'money-1-1' })
    s = ok(s, 'p1', { type: 'bank', card: 'money-1-2' })
    expect(s.playsRemaining).toBe(0)
    expect(err(s, 'p1', { type: 'bank', card: 'money-1-3' }).code).toBe('NO_PLAYS_LEFT')
  })

  it('passes the turn on and resets the play counter', () => {
    let s = ok(game(), 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'endTurn' })
    expect(s.order[s.turnIndex]).toBe('p2')
    expect(s.hasDrawn).toBe(false)
    expect(s.playsRemaining).toBe(0)
  })
})

describe('hand limit', () => {
  it('forces a discard down to seven at end of turn', () => {
    let s = game()
    rig(s, 'p1', ['money-1-0', 'money-1-1', 'money-1-2', 'money-1-3', 'money-2-0'])
    s = ok(s, 'p1', { type: 'draw' })
    expect(s.players[0].hand.length).toBeGreaterThan(7)
    const excess = s.players[0].hand.length - 7
    s = ok(s, 'p1', { type: 'endTurn' })
    expect(s.pending?.type).toBe('discard')
    expect(s.order[s.turnIndex]).toBe('p1')

    const toss = s.players[0].hand.slice(0, excess)
    expect(err(s, 'p1', { type: 'discard', cards: toss.slice(0, excess - 1) }).code).toBe('ILLEGAL_MOVE')
    s = ok(s, 'p1', { type: 'discard', cards: toss })
    expect(s.players[0].hand).toHaveLength(7)
    expect(s.order[s.turnIndex]).toBe('p2')
    expectConservation(s)
  })

  it('does not stall a turn that ends within the limit', () => {
    let s = game()
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'endTurn' })
    expect(s.pending).toBeNull()
  })
})

describe('properties and sets', () => {
  it('plays a property into its own group and rejects a foreign group', () => {
    let s = game()
    rig(s, 'p1', ['prop-brown-0'])
    s = ok(s, 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'red' }).code).toBe('ILLEGAL_MOVE')
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    expect(s.players[0].board[0].cards).toEqual(['prop-brown-0'])
  })

  it('will not let a multi-colour wild start a group on its own', () => {
    let s = game()
    rig(s, 'p1', ['wild-any-0'])
    s = ok(s, 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'playProperty', card: 'wild-any-0', group: 'brown' }).message).toMatch(
      /already hold/,
    )
  })

  it('lets a multi-colour wild join a group already held', () => {
    let s = game()
    rig(s, 'p1', ['prop-brown-0', 'wild-any-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'wild-any-0', group: 'brown' })
    expect(completedSetCount(s.players[0])).toBe(1)
  })

  it('moves a wild between groups for free', () => {
    let s = game()
    rig(s, 'p1', ['wild-red+yellow-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'wild-red+yellow-0', group: 'red' })
    const plays = s.playsRemaining
    s = ok(s, 'p1', { type: 'moveWild', card: 'wild-red+yellow-0', toGroup: 'yellow' })
    expect(s.playsRemaining, 'moveWild is free').toBe(plays)
    expect(s.players[0].board.find((b) => b.group === 'yellow')?.cards).toEqual(['wild-red+yellow-0'])
  })

  it('wins the game at three completed sets', () => {
    let s = game()
    rig(s, 'p1', [
      'prop-brown-0',
      'prop-brown-1',
      'prop-utility-0',
      'prop-utility-1',
      'prop-darkBlue-0',
      'prop-darkBlue-1',
    ])
    s = ok(s, 'p1', { type: 'draw' })
    // Pre-place two sets directly, then complete the third through a real move.
    const p1 = getPlayer(s, 'p1')
    p1.board.push({ group: 'brown', cards: ['prop-brown-0', 'prop-brown-1'], house: null, hotel: null })
    p1.board.push({
      group: 'utility',
      cards: ['prop-utility-0', 'prop-utility-1'],
      house: null,
      hotel: null,
    })
    p1.hand = p1.hand.filter((c) => !c.startsWith('prop-brown') && !c.startsWith('prop-utility'))

    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-darkBlue-0', group: 'darkBlue' })
    expect(s.winner, 'two and a half sets is not a win').toBeNull()
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-darkBlue-1', group: 'darkBlue' })
    expect(s.winner).toBe('p1')
    expect(s.phase).toBe('finished')
    expect(err(s, 'p1', { type: 'endTurn' }).code).toBe('GAME_OVER')
  })
})

describe('buildings', () => {
  it('needs a complete set, a house before a hotel, and refuses rail or utility', () => {
    let s = game()
    rig(s, 'p1', ['prop-brown-0', 'prop-brown-1', 'act-house-0', 'act-hotel-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    expect(err(s, 'p1', { type: 'playBuilding', card: 'act-house-0', group: 'brown' }).message).toMatch(/completed set/)
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-1', group: 'brown' })
    expect(err(s, 'p1', { type: 'playBuilding', card: 'act-hotel-0', group: 'brown' }).message).toMatch(/house first/)
    s = ok(s, 'p1', { type: 'playBuilding', card: 'act-house-0', group: 'brown' })
    expect(s.players[0].board[0].house).toBe('act-house-0')
  })

  it('refuses to build on utilities', () => {
    let s = game()
    rig(s, 'p1', ['prop-utility-0', 'prop-utility-1', 'act-house-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-utility-0', group: 'utility' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-utility-1', group: 'utility' })
    expect(err(s, 'p1', { type: 'playBuilding', card: 'act-house-0', group: 'utility' }).message).toMatch(
      /cannot be built/,
    )
  })
})

describe('pass go', () => {
  it('draws two more cards and discards itself', () => {
    let s = game()
    rig(s, 'p1', ['act-passGo-0'])
    s = ok(s, 'p1', { type: 'draw' })
    const before = s.players[0].hand.length
    s = ok(s, 'p1', { type: 'passGo', card: 'act-passGo-0' })
    expect(s.players[0].hand).toHaveLength(before + 1) // -1 played, +2 drawn
    expect(s.discardPile).toContain('act-passGo-0')
    expectConservation(s)
  })
})

describe('charging and paying', () => {
  it("charges every opponent $2 on It's My Birthday", () => {
    let s = game(3)
    rig(s, 'p1', ['act-birthday-0'])
    // Give both opponents payable money so the debt is real.
    for (const id of ['p2', 'p3']) getPlayer(s, id).bank.push(...pullMoney(s, 2))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'birthday', card: 'act-birthday-0' })
    expect(s.pending?.type).toBe('payment')
    expect(s.pending && s.pending.type === 'payment' && s.pending.debts).toHaveLength(2)
  })

  it('rejects a partial payment when more could be paid', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 3))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    const bank = getPlayer(s, 'p2').bank
    expect(err(s, 'p2', { type: 'pay', cards: [bank[0]] }).message).toMatch(/pay in full/)
  })

  it('accepts everything a player has when they cannot cover the debt', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0'])
    const two = pullMoney(s, 1)
    getPlayer(s, 'p2').bank.push(...two)
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    s = ok(s, 'p2', { type: 'pay', cards: [...getPlayer(s, 'p2').bank] })
    expect(getPlayer(s, 'p2').bank).toHaveLength(0)
    expect(s.pending).toBeNull()
    expectConservation(s)
  })

  it('settles a debt automatically when the debtor owns nothing', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    expect(s.pending, 'no debt should stall when there is nothing to take').toBeNull()
  })

  it('moves paid money into the creditor bank', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 5))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    const pay = pickExactly(s, 'p2', 5)
    s = ok(s, 'p2', { type: 'pay', cards: pay })
    expect(bankTotal(getPlayer(s, 'p1'))).toBeGreaterThanOrEqual(5)
    expectConservation(s)
  })
})

describe('rent', () => {
  it('charges based on how full the set is', () => {
    let s = game()
    rig(s, 'p1', ['prop-brown-0', 'rent-lightBlue+brown-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 4))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    s = ok(s, 'p1', { type: 'rent', card: 'rent-lightBlue+brown-0', group: 'brown' })
    const debts = s.pending && s.pending.type === 'payment' ? s.pending.debts : []
    expect(debts[0].amount, 'one brown card rents for $1M').toBe(1)
  })

  it('refuses rent for a group the card does not cover', () => {
    let s = game()
    rig(s, 'p1', ['prop-red-0', 'rent-lightBlue+brown-0'])
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-red-0', group: 'red' })
    expect(err(s, 'p1', { type: 'rent', card: 'rent-lightBlue+brown-0', group: 'red' }).message).toMatch(
      /does not cover/,
    )
  })

  it('refuses rent with no property in the group', () => {
    let s = game()
    rig(s, 'p1', ['rent-lightBlue+brown-0'])
    s = ok(s, 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'rent', card: 'rent-lightBlue+brown-0', group: 'brown' }).message).toMatch(
      /no property/,
    )
  })

  it('doubles the rent and costs an extra play', () => {
    let s = game()
    rig(s, 'p1', ['prop-brown-0', 'prop-brown-1', 'rent-lightBlue+brown-0', 'act-doubleRent-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 8))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-1', group: 'brown' })
    // Two plays used; doubling needs two more, so it must be refused now.
    expect(err(s, 'p1', {
      type: 'rent', card: 'rent-lightBlue+brown-0', group: 'brown', doubleWith: ['act-doubleRent-0'],
    }).code).toBe('NO_PLAYS_LEFT')
  })

  it('actually doubles the debt when the plays are available', () => {
    // The refusal case above was the only coverage doubling had, so a UI that
    // never sent doubleWith at all looked fine. This asserts the real effect.
    let s = game()
    rig(s, 'p1', ['rent-lightBlue+brown-0', 'act-doubleRent-0'])
    getPlayer(s, 'p1').board.push({
      group: 'brown',
      cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']),
      house: null,
      hotel: null,
    })
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 10))
    s = ok(s, 'p1', { type: 'draw' })

    const plain = rentOf(s, 'brown')
    s = ok(s, 'p1', {
      type: 'rent',
      card: 'rent-lightBlue+brown-0',
      group: 'brown',
      doubleWith: ['act-doubleRent-0'],
    })
    const debts = s.pending && s.pending.type === 'payment' ? s.pending.debts : []
    expect(debts[0].amount, 'a completed brown set rents for $2M, doubled to $4M').toBe(plain * 2)
    expect(s.playsRemaining, 'rent is 1 play, the double is a second').toBe(1)
    expect(s.discardPile).toContain('act-doubleRent-0')
    expect(getPlayer(s, 'p1').hand).not.toContain('act-doubleRent-0')
  })

  it('quadruples with two Double The Rent cards, spending all three plays', () => {
    let s = game()
    rig(s, 'p1', ['rent-lightBlue+brown-0', 'act-doubleRent-0', 'act-doubleRent-1'])
    getPlayer(s, 'p1').board.push({
      group: 'brown',
      cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']),
      house: null,
      hotel: null,
    })
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 20))
    s = ok(s, 'p1', { type: 'draw' })

    const plain = rentOf(s, 'brown')
    s = ok(s, 'p1', {
      type: 'rent',
      card: 'rent-lightBlue+brown-0',
      group: 'brown',
      doubleWith: ['act-doubleRent-0', 'act-doubleRent-1'],
    })
    const debts = s.pending && s.pending.type === 'payment' ? s.pending.debts : []
    expect(debts[0].amount).toBe(plain * 4)
    expect(s.playsRemaining).toBe(0)
  })

  it('refuses a doubleWith card the player does not hold', () => {
    let s = game()
    rig(s, 'p1', ['rent-lightBlue+brown-0'])
    // The deal is random, so make sure nobody actually holds this card before
    // asserting that claiming it is refused.
    pullProps(s, ['act-doubleRent-0'])
    getPlayer(s, 'p1').board.push({
      group: 'brown',
      cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']),
      house: null,
      hotel: null,
    })
    s = ok(s, 'p1', { type: 'draw' })
    expect(
      err(s, 'p1', {
        type: 'rent',
        card: 'rent-lightBlue+brown-0',
        group: 'brown',
        doubleWith: ['act-doubleRent-0'],
      }).code,
    ).toBe('CARD_NOT_IN_HAND')
  })

  it('refuses a doubleWith card that is not a Double The Rent', () => {
    let s = game()
    rig(s, 'p1', ['rent-lightBlue+brown-0', 'act-passGo-0'])
    getPlayer(s, 'p1').board.push({
      group: 'brown',
      cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']),
      house: null,
      hotel: null,
    })
    s = ok(s, 'p1', { type: 'draw' })
    expect(
      err(s, 'p1', {
        type: 'rent',
        card: 'rent-lightBlue+brown-0',
        group: 'brown',
        doubleWith: ['act-passGo-0'],
      }).message,
    ).toMatch(/not a Double The Rent/)
  })

  it('charges only the chosen player with a wild rent card', () => {
    let s = game(3)
    rig(s, 'p1', ['prop-brown-0', 'rent-any-0'])
    for (const id of ['p2', 'p3']) getPlayer(s, id).bank.push(...pullMoney(s, 2))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'playProperty', card: 'prop-brown-0', group: 'brown' })
    s = ok(s, 'p1', { type: 'rent', card: 'rent-any-0', group: 'brown', target: 'p3' })
    const debts = s.pending && s.pending.type === 'payment' ? s.pending.debts : []
    expect(debts.map((d) => d.debtor)).toEqual(['p3'])
  })
})

describe('sly deal, forced deal, deal breaker', () => {
  it('will not steal from a completed set', () => {
    let s = game()
    rig(s, 'p1', ['act-slyDeal-0'])
    getPlayer(s, 'p2').board.push({ group: 'brown', cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'slyDeal', card: 'act-slyDeal-0', target: 'p2', targetCard: 'prop-brown-0' }).message)
      .toMatch(/completed set/)
  })

  it('steals a single loose property', () => {
    let s = game()
    rig(s, 'p1', ['act-slyDeal-0'])
    getPlayer(s, 'p2').board.push({ group: 'red', cards: pullProps(s, ['prop-red-0']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'slyDeal', card: 'act-slyDeal-0', target: 'p2', targetCard: 'prop-red-0' })
    expect(getPlayer(s, 'p1').board.find((b) => b.group === 'red')?.cards).toEqual(['prop-red-0'])
    expect(getPlayer(s, 'p2').board).toHaveLength(0)
    expectConservation(s)
  })

  it('takes a whole completed set with a deal breaker', () => {
    let s = game()
    rig(s, 'p1', ['act-dealBreaker-0'])
    getPlayer(s, 'p2').board.push({ group: 'brown', cards: pullProps(s, ['prop-brown-0', 'prop-brown-1']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'dealBreaker', card: 'act-dealBreaker-0', target: 'p2', group: 'brown' })
    expect(completedSetCount(getPlayer(s, 'p1'))).toBe(1)
    expect(getPlayer(s, 'p2').board).toHaveLength(0)
    expectConservation(s)
  })

  it('swaps two loose properties with a forced deal', () => {
    let s = game()
    rig(s, 'p1', ['act-forcedDeal-0'])
    getPlayer(s, 'p1').board.push({ group: 'green', cards: pullProps(s, ['prop-green-0']), house: null, hotel: null })
    getPlayer(s, 'p2').board.push({ group: 'red', cards: pullProps(s, ['prop-red-0']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', {
      type: 'forcedDeal', card: 'act-forcedDeal-0', target: 'p2', targetCard: 'prop-red-0', ownCard: 'prop-green-0',
    })
    expect(getPlayer(s, 'p1').board.find((b) => b.group === 'red')?.cards).toEqual(['prop-red-0'])
    expect(getPlayer(s, 'p2').board.find((b) => b.group === 'green')?.cards).toEqual(['prop-green-0'])
    expectConservation(s)
  })
})

describe('just say no', () => {
  it('pauses for the victim only when they actually hold the card', () => {
    let s = game()
    rig(s, 'p1', ['act-slyDeal-0'])
    rig(s, 'p2', ['act-justSayNo-0'])
    getPlayer(s, 'p2').board.push({ group: 'red', cards: pullProps(s, ['prop-red-0']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'slyDeal', card: 'act-slyDeal-0', target: 'p2', targetCard: 'prop-red-0' })
    expect(s.pending?.type).toBe('justSayNo')
    expect(legalMoveTypes(s, 'p2')).toEqual(['justSayNo'])
  })

  it('cancels the action when played and unanswered', () => {
    let s = game()
    rig(s, 'p1', ['act-slyDeal-0'])
    rig(s, 'p2', ['act-justSayNo-0'])
    getPlayer(s, 'p2').board.push({ group: 'red', cards: pullProps(s, ['prop-red-0']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'slyDeal', card: 'act-slyDeal-0', target: 'p2', targetCard: 'prop-red-0' })
    s = ok(s, 'p2', { type: 'justSayNo', card: 'act-justSayNo-0' })
    expect(s.pending, 'attacker holds no counter, so it resolves at once').toBeNull()
    expect(getPlayer(s, 'p2').board.find((b) => b.group === 'red')?.cards).toEqual(['prop-red-0'])
    expectConservation(s)
  })

  it('lets the attacker counter a refusal, and the action then lands', () => {
    let s = game()
    rig(s, 'p1', ['act-slyDeal-0', 'act-justSayNo-1'])
    rig(s, 'p2', ['act-justSayNo-0'])
    getPlayer(s, 'p2').board.push({ group: 'red', cards: pullProps(s, ['prop-red-0']), house: null, hotel: null })
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'slyDeal', card: 'act-slyDeal-0', target: 'p2', targetCard: 'prop-red-0' })
    s = ok(s, 'p2', { type: 'justSayNo', card: 'act-justSayNo-0' })
    expect(s.pending?.type).toBe('justSayNo')
    s = ok(s, 'p1', { type: 'justSayNo', card: 'act-justSayNo-1' })
    expect(s.pending).toBeNull()
    expect(getPlayer(s, 'p1').board.find((b) => b.group === 'red')?.cards).toEqual(['prop-red-0'])
    expectConservation(s)
  })

  it('cancels a debt when the debtor refuses', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0'])
    rig(s, 'p2', ['act-justSayNo-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 5))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    expect(s.pending?.type).toBe('justSayNo')
    s = ok(s, 'p2', { type: 'justSayNo', card: 'act-justSayNo-0' })
    expect(s.pending, 'debt never opens').toBeNull()
    expect(bankTotal(getPlayer(s, 'p2'))).toBeGreaterThanOrEqual(5)
  })

  it('refuses a Just Say No when there is nothing pending', () => {
    let s = game()
    rig(s, 'p1', ['act-justSayNo-0'])
    s = ok(s, 'p1', { type: 'draw' })
    expect(err(s, 'p1', { type: 'justSayNo', card: 'act-justSayNo-0' }).message).toMatch(/Nothing to respond/)
  })
})

describe('pending input locks the table', () => {
  it('blocks ordinary plays while a payment is outstanding', () => {
    let s = game()
    rig(s, 'p1', ['act-debtCollector-0', 'money-1-0'])
    getPlayer(s, 'p2').bank.push(...pullMoney(s, 5))
    s = ok(s, 'p1', { type: 'draw' })
    s = ok(s, 'p1', { type: 'debtCollector', card: 'act-debtCollector-0', target: 'p2' })
    expect(err(s, 'p1', { type: 'bank', card: 'money-1-0' }).code).toBe('AWAITING_RESPONSE')
  })
})

describe('conservation across a long random game', () => {
  it('never creates or loses a card over many moves', () => {
    let s = game(3, 'long-game')
    for (let turn = 0; turn < 60 && s.phase === 'playing'; turn++) {
      const actor = s.pending ? pendingActor(s) : s.order[s.turnIndex]
      if (!actor) break
      const types = legalMoveTypes(s, actor)
      if (types.includes('draw')) {
        s = ok(s, actor, { type: 'draw' })
      } else if (types.includes('discard') && s.pending?.type === 'discard') {
        s = ok(s, actor, { type: 'discard', cards: getPlayer(s, actor).hand.slice(0, s.pending.count) })
      } else if (types.includes('justSayNo')) {
        s = ok(s, actor, { type: 'justSayNo', card: null })
      } else if (types.includes('pay')) {
        s = ok(s, actor, { type: 'pay', cards: [...getPlayer(s, actor).bank] })
      } else {
        s = ok(s, actor, { type: 'endTurn' })
      }
      expectConservation(s)
    }
  })
})

// --- test fixtures -------------------------------------------------------

/** Pull money cards worth at least `min` out of the deck. */
function pullMoney(s: GameState, min: number): CardId[] {
  const out: CardId[] = []
  let total = 0
  for (let i = 0; i < s.drawPile.length && total < min; ) {
    const id = s.drawPile[i]
    if (id.startsWith('money-')) {
      out.push(id)
      total += Number(id.split('-')[1])
      s.drawPile.splice(i, 1)
    } else i++
  }
  return out
}

/** Pull specific property cards out of the deck or any hand. */
function pullProps(s: GameState, ids: CardId[]): CardId[] {
  for (const id of ids) {
    const di = s.drawPile.indexOf(id)
    if (di !== -1) s.drawPile.splice(di, 1)
    for (const p of s.players) {
      const hi = p.hand.indexOf(id)
      if (hi !== -1) p.hand.splice(hi, 1)
    }
  }
  return [...ids]
}

/** Choose bank cards summing to exactly `amount`, greedily. */
function pickExactly(s: GameState, id: PlayerId, amount: number): CardId[] {
  const bank = [...getPlayer(s, id).bank].sort(
    (a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]),
  )
  const out: CardId[] = []
  let total = 0
  for (const c of bank) {
    if (total >= amount) break
    out.push(c)
    total += Number(c.split('-')[1])
  }
  return out
}

function pendingActor(s: GameState): PlayerId | null {
  const p = s.pending
  if (!p) return null
  if (p.type === 'discard') return p.player
  if (p.type === 'justSayNo') return p.respondent
  const open = p.debts.find((d) => !d.settled)
  return open?.debtor ?? null
}

/**
 * Behavioural contract every RoomStore backend must satisfy.
 *
 * Imported by store.test.ts and run once per backend. The memory store always
 * runs; the Supabase store runs only when credentials are present, so the same
 * assertions that guard local development also verify a real database.
 */
import { describe, it, expect } from 'vitest'
import type { RoomStore } from './room'
import { CHAT_LIMIT, lobbyOf, viewOf } from './room'
import { MAX_PLAYERS } from '@/game/state'

export function runStoreContract(label: string, makeStore: () => RoomStore) {
  describe(`${label}: lobby`, () => {
    it('creates a room with the host seated and no game yet', async () => {
      const store = makeStore()
      const r = await store.create('Ana', 'host')
      expect(r.ok).toBe(true)
      if (!r.ok) return
      expect(r.room.seats).toHaveLength(1)
      expect(r.room.hostId).toBe('host')
      expect(r.room.state).toBeNull()
      expect(lobbyOf(r.room, 'host').started).toBe(false)
    })

    it('falls back to a numbered name when none is given', async () => {
      const store = makeStore()
      const r = await store.create('   ', 'host')
      if (!r.ok) throw new Error('setup')
      expect(r.room.seats[0].name).toBe('Player 1')
    })

    it('lets a second player join and bumps the version', async () => {
      const store = makeStore()
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      const before = created.room.version
      const joined = await store.join(created.room.code, 'Bo', 'bo')
      expect(joined.ok).toBe(true)
      if (!joined.ok) return
      expect(joined.room.seats.map((s) => s.name)).toEqual(['Ana', 'Bo'])
      expect(joined.room.version).toBe(before + 1)
    })

    it('rejects an unknown code', async () => {
      const store = makeStore()
      const r = await store.join('ZZZZ', 'X', 'x')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NO_SUCH_ROOM')
    })

    it('refuses a duplicate name', async () => {
      const store = makeStore()
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      const r = await store.join(created.room.code, 'ana', 'other')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NAME_TAKEN')
    })

    it('refuses one player too many', async () => {
      const store = makeStore()
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      const code = created.room.code
      for (let i = 1; i < MAX_PLAYERS; i++) {
        const r = await store.join(code, `P${i}`, `p-${i}`)
        expect(r.ok, `join ${i}`).toBe(true)
      }
      const extra = await store.join(code, 'Extra', 'extra')
      expect(extra.ok).toBe(false)
      if (!extra.ok) expect(extra.code).toBe('ROOM_FULL')
    })

    it('treats a repeat join from the same id as a rejoin, without duplicating the seat', async () => {
      const store = makeStore()
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      await store.join(created.room.code, 'Bo', 'bo')
      const again = await store.join(created.room.code, 'whatever', 'host')
      expect(again.ok).toBe(true)
      if (again.ok) expect(again.room.seats).toHaveLength(2)
    })
  })

  describe(`${label}: starting`, () => {
    const ready = async (store: RoomStore, players = 2) => {
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      for (let i = 1; i < players; i++) {
        const r = await store.join(created.room.code, `P${i}`, `p-${i}`)
        if (!r.ok) throw new Error('setup join')
      }
      return created.room.code
    }

    it('only lets the host start', async () => {
      const store = makeStore()
      const code = await ready(store)
      const r = await store.start(code, 'p-1')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NOT_HOST')
    })

    it('needs two players', async () => {
      const store = makeStore()
      const code = await ready(store, 1)
      const r = await store.start(code, 'host')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NEED_MORE_PLAYERS')
    })

    it('deals a game and commits to the seed without revealing it', async () => {
      const store = makeStore()
      const code = await ready(store, 3)
      const r = await store.start(code, 'host')
      expect(r.ok).toBe(true)
      if (!r.ok) return
      expect(r.room.state).not.toBeNull()
      expect(r.room.seedCommit).toMatch(/^[0-9a-f]{64}$/)
      const view = viewOf(r.room, 'host')!
      expect(view.seedCommit).toBe(r.room.seedCommit)
      expect(view.seedReveal, 'the seed stays secret until the game ends').toBeNull()
      expect(JSON.stringify(view).includes(r.room.seed!)).toBe(false)
      expect(view.you.hand).toHaveLength(5)
      expect(view.deckCount).toBe(106 - 15)
    })

    it('cannot be started twice', async () => {
      const store = makeStore()
      const code = await ready(store)
      await store.start(code, 'host')
      const twice = await store.start(code, 'host')
      expect(twice.ok).toBe(false)
      if (!twice.ok) expect(twice.code).toBe('ALREADY_STARTED')
    })

    it('refuses a NEW player after the deal but readmits an existing one', async () => {
      const store = makeStore()
      const code = await ready(store)
      await store.start(code, 'host')
      const late = await store.join(code, 'Late', 'late-id')
      expect(late.ok).toBe(false)
      if (!late.ok) expect(late.code).toBe('ALREADY_STARTED')
      const back = await store.join(code, 'Ana', 'host')
      expect(back.ok, 'a dropped player must be able to rejoin').toBe(true)
    })
  })

  describe(`${label}: moves`, () => {
    const dealt = async (store: RoomStore) => {
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      const code = created.room.code
      const j = await store.join(code, 'Bo', 'bo')
      if (!j.ok) throw new Error('setup join')
      const s = await store.start(code, 'host')
      if (!s.ok) throw new Error('setup start')
      return { code, room: s.room }
    }

    it('rejects moves before the deal', async () => {
      const store = makeStore()
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      await store.join(created.room.code, 'Bo', 'bo')
      const r = await store.move(created.room.code, 'host', 'm1', { type: 'draw' })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NOT_STARTED')
    })

    it('rejects a move from someone outside the room', async () => {
      const store = makeStore()
      const { code } = await dealt(store)
      const r = await store.move(code, 'stranger', 'm1', { type: 'draw' })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NOT_IN_ROOM')
    })

    it('applies a legal move and bumps the version', async () => {
      const store = makeStore()
      const { code, room } = await dealt(store)
      const before = room.version
      const r = await store.move(code, 'host', 'm1', { type: 'draw' })
      expect(r.ok).toBe(true)
      if (!r.ok) return
      expect(r.room.version).toBe(before + 1)
      expect(r.replayed).toBe(false)
      expect(r.room.state!.players[0].hand).toHaveLength(7)
    })

    it('surfaces an illegal move without moving the version', async () => {
      const store = makeStore()
      const { code, room } = await dealt(store)
      const before = room.version
      // Not this player's turn.
      const r = await store.move(code, 'bo', 'm1', { type: 'draw' })
      expect(r.ok).toBe(false)
      if (r.ok) return
      expect(r.code).toBe('ILLEGAL_MOVE')
      expect(r.room?.version).toBe(before)
    })

    it('is IDEMPOTENT: one clientMoveId is applied at most once', async () => {
      const store = makeStore()
      const { code } = await dealt(store)
      const first = await store.move(code, 'host', 'same-id', { type: 'draw' })
      expect(first.ok).toBe(true)
      if (!first.ok) return
      const version = first.room.version
      const hand = first.room.state!.players[0].hand.length

      const replay = await store.move(code, 'host', 'same-id', { type: 'draw' })
      expect(replay.ok).toBe(true)
      if (!replay.ok) return
      expect(replay.replayed, 'the retry must be recognised').toBe(true)
      expect(replay.room.version, 'version must not move').toBe(version)
      expect(replay.room.state!.players[0].hand.length, 'no extra cards drawn').toBe(hand)
    })

    it('recognises a replay even after the game has moved on', async () => {
      // The realistic dropped-response case: the move landed, the client never
      // saw the reply, and by the time it retries the state has advanced. The
      // engine would call the resubmission illegal, so the replay check has to
      // happen before the engine sees it.
      const store = makeStore()
      const { code, room } = await dealt(store)

      const first = await store.move(code, 'host', 'intent-1', { type: 'draw' })
      expect(first.ok).toBe(true)
      if (!first.ok) return

      // Advance the game past that move.
      const hand = first.room.state!.players[0].hand
      const between = await store.move(code, 'host', 'intent-2', { type: 'bank', card: hand[0] })
      expect(between.ok).toBe(true)
      if (!between.ok) return
      const versionNow = between.room.version
      const handNow = between.room.state!.players[0].hand.length

      const replay = await store.move(code, 'host', 'intent-1', { type: 'draw' })
      expect(replay.ok, 'a stale retry must succeed, not error').toBe(true)
      if (!replay.ok) return
      expect(replay.replayed).toBe(true)
      expect(replay.room.version, 'version must not move').toBe(versionNow)
      expect(replay.room.state!.players[0].hand.length, 'no extra draw').toBe(handNow)
      void room
    })

    it('SERIALIZES concurrent moves: no lost update, no duplicated card', async () => {
      const store = makeStore()
      const { code, room } = await dealt(store)
      const base = room.version
      const hand = room.state!.players[0].hand

      const results = await Promise.all([
        store.move(code, 'host', 'a', { type: 'draw' }),
        store.move(code, 'host', 'b', { type: 'bank', card: hand[0] }),
        store.move(code, 'host', 'c', { type: 'bank', card: hand[1] }),
      ])
      const applied = results.filter((r) => r.ok).length

      const after = await store.get(code, 'host')
      if (!after.ok) throw new Error('read back failed')
      expect(after.room.version).toBe(base + applied)

      const s = after.room.state!
      const all = [
        ...s.drawPile,
        ...s.discardPile,
        ...s.players.flatMap((p) => [...p.hand, ...p.bank, ...p.board.flatMap((b) => b.cards)]),
      ]
      expect(new Set(all).size, 'a card was duplicated or lost').toBe(all.length)
      expect(all).toHaveLength(106)
    })

    it('keeps rival hands out of every view', async () => {
      const store = makeStore()
      const { code } = await dealt(store)
      const got = await store.get(code, 'host')
      if (!got.ok) throw new Error('setup')
      for (const viewer of ['host', 'bo']) {
        const json = JSON.stringify(viewOf(got.room, viewer))
        for (const p of got.room.state!.players) {
          if (p.id === viewer) continue
          for (const card of p.hand) {
            expect(json.includes(card), `${viewer} saw ${p.id}'s ${card}`).toBe(false)
          }
        }
        for (const card of got.room.state!.drawPile) {
          expect(json.includes(card), `${viewer} saw deck card ${card}`).toBe(false)
        }
      }
    })
  })

  describe(`${label}: table talk`, () => {
    const seated = async (store: RoomStore) => {
      const created = await store.create('Ana', 'host')
      if (!created.ok) throw new Error('setup')
      const j = await store.join(created.room.code, 'Bo', 'bo')
      if (!j.ok) throw new Error('setup join')
      return created.room.code
    }

    it('records what a player says', async () => {
      const store = makeStore()
      const code = await seated(store)
      const r = await store.say(code, 'host', 'say', '  hello   there  ')
      expect(r.ok).toBe(true)
      if (!r.ok) return
      const last = r.room.messages[r.room.messages.length - 1]
      expect(last.from).toBe('host')
      expect(last.body, 'trimmed and collapsed').toBe('hello there')
    })

    it('refuses an empty message', async () => {
      const store = makeStore()
      const code = await seated(store)
      const r = await store.say(code, 'host', 'say', '   ')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('BAD_MESSAGE')
    })

    it('refuses a reaction that is not on the list', async () => {
      const store = makeStore()
      const code = await seated(store)
      const r = await store.say(code, 'host', 'emote', '<script>')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('BAD_MESSAGE')
    })

    it('throws an egg at a real opponent', async () => {
      const store = makeStore()
      const code = await seated(store)
      const r = await store.say(code, 'host', 'throw', '🥚', 'bo')
      expect(r.ok).toBe(true)
      if (!r.ok) return
      const last = r.room.messages[r.room.messages.length - 1]
      expect(last.kind).toBe('throw')
      expect(last.target).toBe('bo')
    })

    it('refuses a throw at yourself or at a stranger', async () => {
      const store = makeStore()
      const code = await seated(store)
      const atSelf = await store.say(code, 'host', 'throw', '🥚', 'host')
      expect(atSelf.ok).toBe(false)
      const atGhost = await store.say(code, 'host', 'throw', '🥚', 'nobody')
      expect(atGhost.ok).toBe(false)
    })

    it('refuses anyone who is not in the room', async () => {
      const store = makeStore()
      const code = await seated(store)
      const r = await store.say(code, 'stranger', 'say', 'let me in')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.code).toBe('NOT_IN_ROOM')
    })

    it('never lets chat touch the game state', async () => {
      const store = makeStore()
      const code = await seated(store)
      const started = await store.start(code, 'host')
      if (!started.ok) throw new Error('setup start')
      const before = JSON.stringify(started.room.state)

      await store.say(code, 'host', 'say', 'nice set')
      await store.say(code, 'bo', 'throw', '🍅', 'host')

      const after = await store.get(code, 'host')
      if (!after.ok) throw new Error('read back')
      expect(JSON.stringify(after.room.state), 'talk must not move the game').toBe(before)
    })

    it(
      'keeps the history bounded',
      async () => {
        const store = makeStore()
        const code = await seated(store)
        for (let i = 0; i < CHAT_LIMIT + 6; i++) {
          const r = await store.say(code, 'host', 'say', `line ${i}`)
          if (!r.ok) throw new Error('say failed: ' + r.message)
        }
        const got = await store.get(code, 'host')
        if (!got.ok) throw new Error('read back')
        expect(got.room.messages.length).toBeLessThanOrEqual(CHAT_LIMIT)
        expect(got.room.messages[got.room.messages.length - 1].body).toBe(`line ${CHAT_LIMIT + 5}`)
      },
      // Overflowing the cap needs CHAT_LIMIT + 6 writes, and against a real
      // database each one is its own round trip — about half a second apiece.
      // The default 5s budget is for in-memory work, not for 46 network calls.
      60_000,
    )
  })
}

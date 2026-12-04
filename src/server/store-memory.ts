/**
 * In-memory room store.
 *
 * Correct for local development, LAN play, and any single-instance host. NOT
 * correct on serverless, where each instance has its own heap — see getStore().
 *
 * Writes for one room are serialised by chaining onto a per-room promise, which
 * is the in-process equivalent of `SELECT ... FOR UPDATE`.
 */
import { randomUUID } from 'node:crypto'
import type { PlayerId } from '@/game/types'
import type { Move } from '@/game/moves'
import { applyMove } from '@/game/engine'
import { createGame } from '@/game/state'
import { generateCode } from './codes'
import {
  type Failure,
  type MoveOk,
  type Room,
  type RoomStore,
  type StoreOk,
  ROOM_TTL_MS,
  type ChatMessage,
  cleanName,
  fail,
  planJoin,
  planMessage,
  planMove,
  planStart,
  sha256,
  withMessage,
} from './room'

export class MemoryRoomStore implements RoomStore {
  readonly kind = 'memory' as const

  private rooms = new Map<string, Room>()
  /** code -> (clientMoveId -> version). The replay guard. */
  private applied = new Map<string, Map<string, number>>()
  /** One promise chain per room serialises all mutations for that room. */
  private locks = new Map<string, Promise<unknown>>()

  /**
   * Run `fn` with exclusive access to one room. The stored chain is always
   * catch-wrapped so one failed mutation cannot poison the queue.
   */
  private withLock<T>(code: string, fn: () => Promise<T> | T): Promise<T> {
    const previous = this.locks.get(code) ?? Promise.resolve()
    const run = previous.then(fn)
    this.locks.set(
      code,
      run.catch(() => {}),
    )
    return run
  }

  /** Lazy expiry: cheap, and it means no cron job is required. */
  private reap(): void {
    const now = Date.now()
    for (const [code, room] of this.rooms) {
      if (now - room.updatedAt > ROOM_TTL_MS) {
        this.rooms.delete(code)
        this.locks.delete(code)
        this.applied.delete(code)
      }
    }
  }

  private freshCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = generateCode()
      if (!this.rooms.has(code)) return code
    }
    throw new Error('Could not allocate a free room code')
  }

  private see(room: Room, playerId: PlayerId): void {
    const seat = room.seats.find((s) => s.id === playerId)
    if (seat) seat.lastSeen = Date.now()
  }

  async create(name: string, playerId: PlayerId): Promise<StoreOk> {
    this.reap()
    const now = Date.now()
    const code = this.freshCode()
    const room: Room = {
      code,
      hostId: playerId,
      seats: [{ id: playerId, name: cleanName(name, 1), lastSeen: now }],
      state: null,
      seed: null,
      seedCommit: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      messages: [],
    }
    this.rooms.set(code, room)
    this.applied.set(code, new Map())
    return { ok: true, room }
  }

  async join(code: string, name: string, playerId: PlayerId): Promise<StoreOk | Failure> {
    this.reap()
    return this.withLock(code, () => {
      const room = this.rooms.get(code)
      if (!room) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const plan = planJoin(room, playerId, name)
      if ('ok' in plan) return plan

      if (plan.kind === 'rejoin') {
        this.see(room, playerId)
        room.updatedAt = Date.now()
        return { ok: true as const, room }
      }

      // 'seat' and 'rename' both change the roster, so both bump the version.
      room.seats = plan.seats
      room.version++
      room.updatedAt = Date.now()
      return { ok: true as const, room }
    })
  }

  async start(code: string, playerId: PlayerId): Promise<StoreOk | Failure> {
    this.reap()
    return this.withLock(code, () => {
      const room = this.rooms.get(code)
      if (!room) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const problem = planStart(room, playerId)
      if (problem) return problem

      const seed = randomUUID()
      room.seed = seed
      room.seedCommit = sha256(seed)
      room.state = createGame(
        room.seats.map((s) => ({ id: s.id, name: s.name })),
        seed,
      )
      room.version++
      room.updatedAt = Date.now()
      return { ok: true as const, room }
    })
  }

  async move(
    code: string,
    playerId: PlayerId,
    clientMoveId: string,
    move: Move,
  ): Promise<MoveOk | (Failure & { room?: Room })> {
    this.reap()
    return this.withLock(code, () => {
      const room = this.rooms.get(code)
      if (!room) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const problem = planMove(room, playerId)
      if (problem) return problem

      this.see(room, playerId)
      const applied = this.applied.get(code) ?? new Map<string, number>()
      this.applied.set(code, applied)

      if (applied.has(clientMoveId)) {
        // Already handled; hand back the current room so the client resyncs.
        return { ok: true as const, room, replayed: true }
      }

      const result = applyMove(room.state!, { playerId, clientMoveId, move })
      if (!result.ok) {
        room.updatedAt = Date.now()
        return { ...fail('ILLEGAL_MOVE', result.error.message), room }
      }

      room.state = result.state
      room.version++
      room.updatedAt = Date.now()
      applied.set(clientMoveId, room.version)
      // Keep the replay table bounded; a game is a few hundred moves at most.
      if (applied.size > 500) {
        const oldest = applied.keys().next().value
        if (oldest !== undefined) applied.delete(oldest)
      }
      return { ok: true as const, room, replayed: false }
    })
  }

  async get(code: string, playerId: PlayerId | null): Promise<StoreOk | Failure> {
    this.reap()
    const room = this.rooms.get(code)
    if (!room) return fail('NO_SUCH_ROOM', 'No room with that code.')
    if (playerId) {
      this.see(room, playerId)
      room.updatedAt = Date.now()
    }
    return { ok: true, room }
  }

  async say(
    code: string,
    from: PlayerId,
    kind: ChatMessage['kind'],
    body: string,
    target?: PlayerId,
  ): Promise<StoreOk | Failure> {
    this.reap()
    return this.withLock(code, () => {
      const room = this.rooms.get(code)
      if (!room) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const plan = planMessage(room, from, kind, body, target)
      if ('ok' in plan) return plan

      room.messages = withMessage(room, plan.message)
      // Table talk IS a change other clients must see, so it moves the version.
      room.version++
      room.updatedAt = Date.now()
      this.see(room, from)
      return { ok: true as const, room }
    })
  }

  /** Test helper: forget everything. */
  clear(): void {
    this.rooms.clear()
    this.locks.clear()
    this.applied.clear()
  }

  get size(): number {
    return this.rooms.size
  }
}

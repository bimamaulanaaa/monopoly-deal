/**
 * Postgres-backed room store (Supabase).
 *
 * This is the store that makes serverless hosting correct: every instance reads
 * and writes the same rows, so it does not matter which lambda serves a request.
 *
 * Write protocol for every mutation:
 *
 *   1. SELECT the room (version N, state)
 *   2. validate + run the pure engine in Node -> new state
 *   3. RPC commit_room(expected_version = N, ...) which takes the ROW LOCK and
 *      only writes if the version is still N
 *
 * A concurrent writer that got there first leaves us with status 'stale'; we
 * retry from step 1 with a small budget. Because step 2 is pure, retrying is
 * always safe.
 *
 * Presence is deliberately NOT part of this protocol: touch_seat() updates
 * lastSeen without bumping `version`, because every player polls the version
 * constantly and bumping it on each poll would trigger an endless refetch storm.
 */
import { randomUUID } from 'node:crypto'
import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import type { GameState, PlayerId } from '@/game/types'
import type { Move } from '@/game/moves'
import { applyMove } from '@/game/engine'
import { createGame } from '@/game/state'
import { generateCode } from './codes'
import {
  CAS_RETRY_BUDGET,
  type Failure,
  type MoveOk,
  type Room,
  type RoomStore,
  type Seat,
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

interface RoomRow {
  code: string
  host_id: string
  seats: Seat[]
  state: GameState | null
  seed: string | null
  seed_commit: string | null
  version: number
  created_at: string
  updated_at: string
  messages: ChatMessage[] | null
}

type CommitStatus = 'ok' | 'stale' | 'duplicate' | 'missing'

interface CommitResult {
  status: CommitStatus
  version: number | null
  room: RoomRow | null
}

const toRoom = (row: RoomRow): Room => ({
  code: row.code,
  hostId: row.host_id,
  seats: row.seats ?? [],
  state: row.state,
  seed: row.seed,
  seedCommit: row.seed_commit,
  version: row.version,
  createdAt: Date.parse(row.created_at),
  updatedAt: Date.parse(row.updated_at),
  messages: row.messages ?? [],
})

/** Postgres unique-violation, used to detect a room-code collision. */
const UNIQUE_VIOLATION = '23505'

export class SupabaseRoomStore implements RoomStore {
  readonly kind = 'supabase' as const
  private db: SupabaseClient
  /** Rooms are reaped opportunistically rather than on a schedule. */
  private lastReap = 0

  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-application-name': 'deal-cards' } },
    })
  }

  private storeError(where: string, detail: unknown): Failure {
    // Log the real cause server-side; never hand database internals to a client.
    console.error(`[deal-cards] store error in ${where}:`, detail)
    return fail('STORE_ERROR', 'The server could not reach the game database.')
  }

  private async fetchRow(code: string): Promise<RoomRow | null | Failure> {
    const { data, error } = await this.db.from('rooms').select('*').eq('code', code).maybeSingle()
    if (error) return this.storeError('fetchRow', error)
    return (data as RoomRow | null) ?? null
  }

  /**
   * Fetch the room together with whether this move intent has already been
   * applied.
   *
   * The two go together because the replay check MUST happen before the engine
   * runs. Replaying a move whose effect is already in `state` would be judged
   * illegal by the engine ("you have already drawn this turn") and the request
   * would fail — which is precisely the situation idempotency exists to make
   * safe. Checking only at commit time is too late.
   */
  private async fetchRowAndReplay(
    code: string,
    clientMoveId: string,
  ): Promise<Failure | { row: RoomRow | null; alreadyApplied: boolean }> {
    const [roomRes, moveRes] = await Promise.all([
      this.db.from('rooms').select('*').eq('code', code).maybeSingle(),
      this.db
        .from('room_moves')
        .select('version')
        .eq('code', code)
        .eq('client_move_id', clientMoveId)
        .maybeSingle(),
    ])
    if (roomRes.error) return this.storeError('fetchRowAndReplay/rooms', roomRes.error)
    if (moveRes.error) return this.storeError('fetchRowAndReplay/room_moves', moveRes.error)
    return {
      row: (roomRes.data as RoomRow | null) ?? null,
      alreadyApplied: moveRes.data != null,
    }
  }

  private async commit(args: {
    code: string
    expectedVersion: number
    seats?: Seat[]
    state?: GameState
    seed?: string
    seedCommit?: string
    clientMoveId?: string
    messages?: ChatMessage[]
  }): Promise<CommitResult | Failure> {
    const { data, error } = await this.db.rpc('commit_room', {
      p_code: args.code,
      p_expected_version: args.expectedVersion,
      p_seats: args.seats ?? null,
      p_state: args.state ?? null,
      p_seed: args.seed ?? null,
      p_seed_commit: args.seedCommit ?? null,
      p_client_move_id: args.clientMoveId ?? null,
      p_messages: args.messages ?? null,
    })
    if (error) return this.storeError('commit_room', error)
    // The function returns a single-row table.
    const row = Array.isArray(data) ? data[0] : data
    if (!row) return this.storeError('commit_room', 'empty result')
    return row as CommitResult
  }

  private async touch(code: string, playerId: PlayerId): Promise<void> {
    // Fire and forget: presence is a nicety, never worth failing a request over.
    const { error } = await this.db.rpc('touch_seat', { p_code: code, p_player_id: playerId })
    if (error) console.error('[deal-cards] touch_seat failed:', error)
  }

  private async maybeReap(): Promise<void> {
    const now = Date.now()
    // At most once a minute per instance; the query is cheap but not free.
    if (now - this.lastReap < 60_000) return
    this.lastReap = now
    const { error } = await this.db.rpc('reap_rooms', { p_ttl_seconds: Math.floor(ROOM_TTL_MS / 1000) })
    if (error) console.error('[deal-cards] reap_rooms failed:', error)
  }

  async create(name: string, playerId: PlayerId): Promise<StoreOk | Failure> {
    void this.maybeReap()
    const seat: Seat = { id: playerId, name: cleanName(name, 1), lastSeen: Date.now() }

    // Codes are short, so a collision is possible; the primary key catches it
    // and we simply try another.
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateCode()
      const { data, error } = await this.db
        .from('rooms')
        .insert({
          code,
          host_id: playerId,
          seats: [seat],
          state: null,
          seed: null,
          seed_commit: null,
          version: 1,
          messages: [],
        })
        .select('*')
        .single()

      if (!error) return { ok: true, room: toRoom(data as RoomRow) }
      if (error.code !== UNIQUE_VIOLATION) return this.storeError('create', error)
    }
    return fail('STORE_ERROR', 'Could not allocate a free room code. Try again.')
  }

  async join(code: string, name: string, playerId: PlayerId): Promise<StoreOk | Failure> {
    for (let attempt = 0; attempt <= CAS_RETRY_BUDGET; attempt++) {
      const row = await this.fetchRow(code)
      if (row && 'ok' in row) return row
      if (!row) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const room = toRoom(row)
      const plan = planJoin(room, playerId, name)
      if ('ok' in plan) return plan

      if (plan.kind === 'rejoin') {
        // Reclaiming your own seat is not a change rivals must react to, so it
        // updates presence only and leaves the version alone. A 'rename' does
        // change the roster and falls through to the versioned commit below.
        await this.touch(code, playerId)
        return { ok: true, room }
      }

      const result = await this.commit({ code, expectedVersion: room.version, seats: plan.seats })
      if ('ok' in result) return result
      if (result.status === 'missing') return fail('NO_SUCH_ROOM', 'No room with that code.')
      if (result.status === 'stale') continue // someone else joined first; re-plan
      if (result.room) return { ok: true, room: toRoom(result.room) }
    }
    return fail('CONFLICT', 'The room was changing too fast. Try again.')
  }

  async start(code: string, playerId: PlayerId): Promise<StoreOk | Failure> {
    for (let attempt = 0; attempt <= CAS_RETRY_BUDGET; attempt++) {
      const row = await this.fetchRow(code)
      if (row && 'ok' in row) return row
      if (!row) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const room = toRoom(row)
      const problem = planStart(room, playerId)
      if (problem) return problem

      const seed = randomUUID()
      const state = createGame(
        room.seats.map((s) => ({ id: s.id, name: s.name })),
        seed,
      )

      const result = await this.commit({
        code,
        expectedVersion: room.version,
        state,
        seed,
        seedCommit: sha256(seed),
      })
      if ('ok' in result) return result
      if (result.status === 'missing') return fail('NO_SUCH_ROOM', 'No room with that code.')
      if (result.status === 'stale') continue // a late joiner landed; re-deal
      if (result.room) return { ok: true, room: toRoom(result.room) }
    }
    return fail('CONFLICT', 'The room was changing too fast. Try again.')
  }

  async move(
    code: string,
    playerId: PlayerId,
    clientMoveId: string,
    move: Move,
  ): Promise<MoveOk | (Failure & { room?: Room })> {
    for (let attempt = 0; attempt <= CAS_RETRY_BUDGET; attempt++) {
      const fetched = await this.fetchRowAndReplay(code, clientMoveId)
      if ('ok' in fetched) return fetched
      const { row, alreadyApplied } = fetched
      if (!row) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const room = toRoom(row)

      // Idempotency check BEFORE the engine. By now `state` already contains
      // this move's effect, so asking the engine again would (correctly) call
      // it illegal. The commit-time check below still guards the narrower case
      // of two identical requests racing each other.
      if (alreadyApplied) {
        void this.touch(code, playerId)
        return { ok: true, room, replayed: true }
      }

      const problem = planMove(room, playerId)
      if (problem) return problem

      const result = applyMove(room.state!, { playerId, clientMoveId, move })
      if (!result.ok) {
        void this.touch(code, playerId)
        return { ...fail('ILLEGAL_MOVE', result.error.message), room }
      }

      const commit = await this.commit({
        code,
        expectedVersion: room.version,
        state: result.state,
        clientMoveId,
      })
      if ('ok' in commit) return commit

      if (commit.status === 'missing') return fail('NO_SUCH_ROOM', 'No room with that code.')

      if (commit.status === 'duplicate') {
        // This exact intent already landed — a retried request, not a new move.
        return commit.room
          ? { ok: true, room: toRoom(commit.room), replayed: true }
          : fail('CONFLICT', 'That move was already applied.')
      }

      if (commit.status === 'stale') continue // re-read and re-evaluate legality

      if (commit.room) return { ok: true, room: toRoom(commit.room), replayed: false }
    }
    // Losing the race three times running means real contention, not a blip.
    return fail('CONFLICT', 'Someone else moved first. Try again.')
  }

  async say(
    code: string,
    from: PlayerId,
    kind: ChatMessage['kind'],
    body: string,
    target?: PlayerId,
  ): Promise<StoreOk | Failure> {
    for (let attempt = 0; attempt <= CAS_RETRY_BUDGET; attempt++) {
      const row = await this.fetchRow(code)
      if (row && 'ok' in row) return row
      if (!row) return fail('NO_SUCH_ROOM', 'No room with that code.')

      const room = toRoom(row)
      const plan = planMessage(room, from, kind, body, target)
      if ('ok' in plan) return plan

      const result = await this.commit({
        code,
        expectedVersion: room.version,
        messages: withMessage(room, plan.message),
      })
      if ('ok' in result) return result
      if (result.status === 'missing') return fail('NO_SUCH_ROOM', 'No room with that code.')
      if (result.status === 'stale') continue // someone spoke first; re-read and retry
      if (result.room) return { ok: true, room: toRoom(result.room) }
    }
    return fail('CONFLICT', 'The room was changing too fast. Try again.')
  }

  async get(code: string, playerId: PlayerId | null): Promise<StoreOk | Failure> {
    const row = await this.fetchRow(code)
    if (row && 'ok' in row) return row
    if (!row) return fail('NO_SUCH_ROOM', 'No room with that code.')
    if (playerId) void this.touch(code, playerId)
    return { ok: true, room: toRoom(row) }
  }
}

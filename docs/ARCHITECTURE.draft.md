# Realtime Multiplayer Architecture — Turn-Based Card Game on Vercel

> Status: implementation-ready. Every open question below has a chosen answer. Where an alternative is viable it is named and the trade-off is stated, but the default is decided.

---

## 0. The load-bearing idea, stated first

**The realtime transport is a doorbell, not a mail carrier.**

The pub/sub channel carries only `{ kind, version, seq }` — about 40 bytes, no game data ever. When a client hears the doorbell it makes an authenticated `GET` to our own API, which returns a **server-redacted view built for that one player**.

Consequences, all of them good:

1. Hidden information is safe *by construction*, not by vendor ACL configuration. Even a fully compromised or wiretapped realtime channel leaks nothing, because nothing secret is in it.
2. The transport becomes trivially swappable — anything that can deliver a 40-byte hint works, including a 1.5 s polling loop. That is what gives us the zero-third-party-account demo mode for free.
3. We are not paying a realtime vendor for throughput or message size, so their free-tier message quotas are irrelevant and only their *connection* caps matter.
4. The cost is one extra round trip (~80–250 ms) per state change. At "a few hundred ms is fine," this is free.

The transport TypeScript interface is deliberately designed so that it is **not possible** to put a card in a message — there is no free-form payload field. The type system enforces the security property.

---

## 1. Vercel platform reality check (honest version)

| Claim | Reality as of Sept 2026 |
|---|---|
| Vercel functions can't hold long-lived WebSocket servers | **Mostly still true, and true in the way that matters.** Vercel shipped WebSocket support on Fluid compute (public beta), so a function *can* serve a WS connection. But it is still one function invocation per connection, bound by max duration (**Hobby: 300 s default and hard maximum**; Pro: 800 s, 1800 s extended beta), and — critically — **there is no way to route two players' sockets to the same instance**. No shared memory, no sticky per-room routing. So even with WS you need external authoritative state and an external fan-out. It does not change this design. |
| SSE works | Yes. Node runtime streams up to the 300 s max duration; Edge runtime must send first byte within 25 s, then streams up to 300 s. Either way the connection **dies on a timer** and must reconnect. |
| Function payload cap | 4.5 MB request/response. Irrelevant here (views are a few KB). |
| Cron granularity | **Hobby: 100 jobs but minimum interval once per day, ±59 min precision.** Pro: per-minute. This forces lazy expiry (§8) rather than relying on a cron sweep. |
| Default region | Single region, `iad1` by default. Fine; set it explicitly and colocate the DB region. |

**Design conclusion:** the authority is *stateless request handlers over a transactional store*. No process holds the game. Every mutation is a read-compute-compare-and-swap against durable storage.

---

## 2. Options compared

Free-tier figures verified Sept 2026; all are subject to vendor change, cited at the end.

| Option | Free tier | Fits as authority? | Fits as doorbell? | Verdict |
|---|---|---|---|---|
| **Supabase (Postgres + Realtime Broadcast)** | 200 concurrent peak connections, 2 M msgs/mo, 100 msg/s, 100 channel joins/s, 100 channels per connection, 20 presence msg/s; 500 MB DB; **projects pause after 7 days of inactivity** | **Yes** — real transactions, `SELECT … FOR UPDATE`, SQL for lobby lists and reaping | Yes — `broadcast` on a private channel, publishable from a SQL trigger | **RECOMMENDED** |
| Pusher Channels (Sandbox) | **100 concurrent connections**, 200 k msgs/day, unlimited channels | No | Yes | Rejected |
| Ably (Free) | 6 M msgs/mo, 200 concurrent connections, **200 concurrent channels**, 500 msg/s | No | Yes, best-in-class | Rejected |
| Upstash Redis + SSE | 500 k commands/mo, 256 MB, 10 GB egress/mo, 10 MB max request, 10 k cmd/s | Partially | Awkwardly | Rejected |
| Vercel KV | — | — | — | **Does not exist.** Sunset Dec 2024 |
| Liveblocks (Free) | 500 monthly active rooms, unlimited MAU, 10 simultaneous connections/room, **3,000 monthly anonymous connections**, 256 MB storage | No | Yes | Rejected |
| PartyKit / Cloudflare Durable Objects | DO on Workers Free: **SQLite-backed only**, 100 k requests/day, 13,000 GB-s/day, 5 M rows read/day, 100 k rows written/day, 5 GB storage | **Best in class** | Best in class | Rejected *on the Vercel constraint only* |

### Recommendation: Supabase Postgres as authority + Supabase Realtime Broadcast as doorbell + a `poll` transport as the zero-config default

Reasons, in priority order:

1. **We need a transactional store regardless.** Correct concurrency control (§5) wants `SELECT … FOR UPDATE` inside a stored function. Postgres gives it. Choosing any pure pub/sub vendor means *also* provisioning a database — two vendors, two failure modes, two dashboards.
2. **One account, one integration, one env-var block.** Same client library covers store and doorbell.
3. **RLS as a hard wall.** We enable RLS on every game table and write **zero policies**. Anon and authenticated roles therefore have no access to game rows at all. Clients never query game state from Postgres — only our route handlers, using the service role key, which never leaves the server. There is no path by which a browser can read `rooms.state`.
4. **`realtime.send()` from a SQL trigger** means the doorbell rings as part of the same transaction that commits the move. No "wrote the state but failed to publish" window.
5. Its weak free-tier numbers (2 M msgs/mo, 100 msg/s) do not bind us, because our doorbell payload is 40 bytes and our message rate is ~1 per player action.

**Watch item:** the 7-day inactivity pause is the real operational hazard on Free. Mitigate with a daily Vercel cron hitting `/api/cron/reap`, which touches the DB and resets the timer. That single cron job serves both purposes.

### Rejected options and their specific failure modes

**Pusher Channels — failure mode: the 100-concurrent-connection Sandbox cap hard-stops you at 20 live rooms.** Five players per room, one socket each. The 21st room's players silently fail to subscribe. Secondary failure: Pusher stores nothing, so you still need a database, and `private-`/`presence-` channel auth solves *who may subscribe* while doing nothing about *what's in the payload* — which actively tempts a developer into `channel.trigger('state', fullState)`, the exact cheating vulnerability we're eliminating.

**Ably — failure mode: you take on a second vendor and get nothing for it.** Ably is genuinely the best pure pub/sub here (6 M msgs/mo, 200 concurrent channels ≈ 200 live rooms, superb reconnect with message continuity and `Last-Event-ID`-style resume). But our doorbell is 40 bytes at ~0.2 msg/s per room; we would be buying a Ferrari to move a postcard. Its resume-from-serial feature, the one thing that would justify it, is redundant because a redacted snapshot GET is our resync path and is idempotent. Concrete cap: 200 concurrent channels = 200 live rooms, roughly the same ceiling as Supabase's 200 connections but split across two bills.

**Upstash Redis + SSE — failure mode: the SSE half is structurally broken on Vercel and the Redis half loses SQL you need.**
- Upstash's HTTP REST API **cannot `SUBSCRIBE`** (it is stateless request/response). So an SSE handler must either (a) internally poll Redis on a timer — you're paying for polling and merely hiding it, at 2 Redis commands/sec/connection against a 500 k commands/month budget, which is ~7 hours of a single 5-player game before the free tier is gone — or (b) open a real TCP Redis connection with `ioredis` and `SUBSCRIBE`, which works inside one invocation but dies at Vercel's **300 s max duration**, producing a guaranteed reconnect every five minutes for every player, forever.
- Atomic CAS is *possible* (a five-line `EVAL` script comparing a version and setting) and that does not violate "pure TS engine," so this is not the killer. The killer is losing SQL: listing a player's rooms, reaping stale lobbies by predicate, and any future admin view all become key-scan gymnastics.

**Vercel KV — failure mode: you would be writing against a deprecated SDK for a product that no longer exists.** Vercel sunset KV; existing stores were auto-migrated to Upstash Redis in Dec 2024, and `@vercel/kv` on npm carries a deprecation notice (last publish v3.0.0, Sept 2024). New projects install a Redis integration from the Vercel Marketplace, which *is* Upstash. So "Vercel KV" collapses into the Upstash option above.

**Liveblocks — failure mode: its core abstraction is the vulnerability.** Liveblocks Storage is a client-authoritative CRDT: every connected client holds and mutates the shared document. That is precisely the "broadcast the whole state" design we are trying to eliminate. To use it safely you would disable Storage, ignore Presence, and use it as a dumb broadcast pipe — paying for a CRDT engine you turned off. Hard cap: **3,000 monthly anonymous connections** on Free ≈ 600 five-player sessions per month, and our players are anonymous by requirement (§9). One busy weekend exhausts it and the plan pauses.

**PartyKit / Cloudflare Durable Objects — failure mode: it isn't Vercel.** Technically this is the *right* architecture for this problem and I want to be unambiguous about that: a Durable Object is a single-threaded stateful actor addressed by room code. Concurrency control becomes free (no CAS, no retry loop — the DO processes one request at a time by definition). Hidden information becomes natural (the DO holds the deck and sends per-socket messages). WebSocket Hibernation means idle rooms cost nothing. Free tier is workable: 100 k requests/day, 5 GB SQLite.

The failure mode is entirely operational: it is a second deploy target (`wrangler`), a second runtime, a second CI path, a second secrets store, and a CORS/auth seam between the Next.js app and the Worker. The Next.js app degrades into a thin client. Given "Deployed on Vercel" as a hard constraint, it's out.

**Because the abstraction in §3 isolates both store and transport, migrating later is bounded work:** implement `DurableObjectTransport` (client + server), move `applyMove` into the DO, delete the CAS retry loop, keep the engine, keep the redaction layer, keep every route's request/response shape. Estimate: 1–2 days. If the Vercel constraint is ever relaxed, do this.

---

## 3. The transport abstraction

```ts
// lib/realtime/types.ts
export type RoomCode = string;              // 4 chars, uppercase, unambiguous alphabet
export type Unsubscribe = () => void;

/**
 * A Signal is a DOORBELL. It says "something changed, come and look."
 * It NEVER carries game data. This type has no free-form payload field
 * and that is a deliberate, load-bearing security decision:
 * it is not possible to leak a hand through this interface.
 */
export type Signal =
  | { kind: 'state';    version: number; seq: number }
  | { kind: 'presence'; version: number; seq: number }
  | { kind: 'closed';   version: number; seq: number; reason: 'finished' | 'expired' };

export type ConnStatus =
  | 'connecting' | 'open' | 'reconnecting' | 'degraded' | 'closed';

/** Server half. Used only inside route handlers. */
export interface ServerTransport {
  readonly id: 'local' | 'poll' | 'supabase';
  /** Fire-and-forget. MUST NOT throw into the request path; log and swallow. */
  publish(code: RoomCode, signal: Signal): Promise<void>;
  /**
   * Room-scoped, short-lived credentials the browser needs to subscribe.
   * Returns null for transports needing none (local, poll).
   * MUST NOT return any broadly-scoped key.
   */
  mintClientCredentials(
    code: RoomCode,
    playerId: string
  ): Promise<{ token: string; expiresAt: number } | null>;
}

/** Client half. Browser only. */
export interface ClientTransport {
  readonly id: 'local' | 'poll' | 'supabase';
  subscribe(
    code: RoomCode,
    handlers: {
      onSignal: (s: Signal) => void;
      onStatus: (s: ConnStatus) => void;
    },
    credentials?: { token: string; expiresAt: number } | null
  ): Unsubscribe;
}
```

### The four contract clauses every implementation must honour

1. **At-most-once delivery.** Signals may be dropped. The client must remain correct if *every* signal is lost — guaranteed by a 10 s belt-and-braces poll that runs under all transports.
2. **Unordered and duplicable.** The client tracks `maxSeenVersion` and ignores any signal with `version <= maxSeenVersion`.
3. **No data, ever.** Enforced by the type. Code review rule: any PR widening `Signal` requires a security sign-off.
4. **`publish` never fails a request.** Wrap in `try/catch`, log, continue. A committed move with an unrung doorbell is recovered by clause 1's fallback poll within 10 s.

### The three implementations

**`local` — zero config, the default.** Store is in-memory; cross-tab delivery via `BroadcastChannel('game:' + code)`. Server-side `publish` writes to a module-global `EventEmitter` that the same-process SSE route reads, and the browser half listens on `BroadcastChannel`. Works with `next dev` and a single browser, multiple tabs. **Single-instance only** — add a startup guard that logs a loud warning if `NODE_ENV === 'production' && GAME_STORE === 'memory'`.

**`poll` — real multiplayer, still zero third-party accounts.** `subscribe` runs `setInterval(1500)` against `GET /api/rooms/:code/version`, a handler that returns `{ version, seq, status }` and nothing else. Reports `'degraded'` status so the UI can show a subtle indicator. Backs off to 5 s after 2 minutes of no local input, and to 30 s when `document.hidden`. Cost at 5 players: ~3.3 req/s per active room — trivially inside Vercel Hobby. **This is the honest answer to "runnable with zero accounts on real phones."**

**`supabase` — production.** Client subscribes to a private channel; server publishes via `realtime.send()` inside the move transaction.

```ts
// lib/realtime/supabase.client.ts
subscribe(code, { onSignal, onStatus }, creds) {
  const sb = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
  sb.realtime.setAuth(creds!.token);      // room-scoped JWT from /realtime-token
  const ch = sb.channel(`room:${code}`, { config: { private: true } })
    .on('broadcast', { event: 'signal' }, ({ payload }) => onSignal(payload as Signal))
    .subscribe((s) => onStatus(
      s === 'SUBSCRIBED' ? 'open' :
      s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'reconnecting' : 'connecting'
    ));
  return () => { sb.removeChannel(ch); };
}
```

The client's token is minted per room (§9), so a player cannot subscribe to a room they are not seated in. Even if they could, the channel carries nothing.

### Env selection

```
# NOTHING SET  → GAME_STORE=memory, GAME_TRANSPORT=local. Boots and demos, zero accounts.
GAME_STORE=memory | postgres        # default: memory
GAME_TRANSPORT=local | poll | supabase
                                    # default: local when store=memory, poll when store=postgres
SESSION_SECRET=<32+ random bytes>   # dev falls back to a constant + loud warning
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=          # server only; NEVER prefixed NEXT_PUBLIC_
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_JWT_SECRET=                # to sign room-scoped realtime tokens
CRON_SECRET=
```

Invalid combinations fail fast at boot in `lib/env.ts` (zod schema): `GAME_TRANSPORT=supabase` requires all four Supabase vars; `GAME_STORE=postgres` requires `SUPABASE_URL` + service role key.

---

## 4. Authoritative data model

Postgres. Every table has RLS enabled and **no policies** — all access is service-role from route handlers.

```sql
create extension if not exists pgcrypto;

-- ─── rooms ────────────────────────────────────────────────────────────────
create table public.rooms (
  id              uuid primary key default gen_random_uuid(),
  code            text        not null,
  status          text        not null default 'lobby'
                    check (status in ('lobby','active','finished','abandoned')),
  host_player_id  uuid        not null,
  version         integer     not null default 0,   -- CAS token; +1 per accepted move
  seq             integer     not null default 0,   -- monotonic event cursor
  state           jsonb       not null,             -- FULL state. Contains secrets.
  config          jsonb       not null default '{}'::jsonb,
  seed_commit     text        not null,             -- sha256(seed) published at start
  seed            text,                             -- NULL until status='finished'
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  expires_at      timestamptz not null default now() + interval '24 hours'
);

-- Codes are unique only among OPEN rooms, so short codes are recyclable.
create unique index rooms_open_code_uidx
  on public.rooms (upper(code))
  where status in ('lobby','active');

create index rooms_expiry_idx on public.rooms (expires_at) where status <> 'abandoned';

-- ─── room_players ─────────────────────────────────────────────────────────
create table public.room_players (
  room_id       uuid        not null references public.rooms(id) on delete cascade,
  player_id     uuid        not null,
  seat          smallint    not null check (seat between 0 and 4),
  display_name  text        not null check (char_length(display_name) between 1 and 24),
  is_host       boolean     not null default false,
  joined_at     timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  left_at       timestamptz,
  primary key (room_id, player_id)
);

create unique index room_players_seat_uidx on public.room_players (room_id, seat);

-- ─── room_events : the replay log, split public/private ───────────────────
create table public.room_events (
  room_id          uuid        not null references public.rooms(id) on delete cascade,
  seq              integer     not null,
  kind             text        not null,
  actor_player_id  uuid,
  public_payload   jsonb       not null default '{}'::jsonb,
  -- keyed by player_id; each player receives ONLY their own entry
  private_payloads jsonb       not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  primary key (room_id, seq)
);

-- ─── room_moves : idempotency ledger ──────────────────────────────────────
create table public.room_moves (
  room_id         uuid        not null references public.rooms(id) on delete cascade,
  client_move_id  text        not null check (char_length(client_move_id) between 8 and 64),
  player_id       uuid        not null,
  move            jsonb       not null,
  accepted        boolean     not null,
  rejection_code  text,
  result_version  integer,
  created_at      timestamptz not null default now(),
  primary key (room_id, client_move_id)     -- ← the double-submit guarantee
);

-- ─── lock everything down ─────────────────────────────────────────────────
alter table public.rooms        enable row level security;
alter table public.room_players enable row level security;
alter table public.room_events  enable row level security;
alter table public.room_moves   enable row level security;
-- Intentionally NO policies. anon/authenticated get nothing.
-- Service role bypasses RLS; it exists only in server env.

-- Realtime: allow authenticated clients to RECEIVE broadcasts on room topics.
create policy "receive room broadcasts"
  on realtime.messages for select to authenticated
  using (realtime.topic() like 'room:%');
-- No INSERT policy: clients cannot publish. Only realtime.send() from our
-- SECURITY DEFINER function does.
```

### `rooms.state` shape (the full, secret-bearing state)

```ts
// lib/engine/types.ts  — pure, no I/O, no Date.now(), no Math.random()
export type CardId = string;                 // e.g. "H7", "SK"
export type PlayerId = string;               // uuid
export type Phase = 'lobby' | 'play' | 'scoring' | 'over';

export interface FullState {
  readonly schema: 1;
  readonly rng: { seed: string; cursor: number };   // SERVER-ONLY
  readonly deck: readonly CardId[];                 // SERVER-ONLY (order is secret)
  readonly hands: Readonly<Record<PlayerId, readonly CardId[]>>; // OWNER-ONLY
  readonly discard: readonly CardId[];              // public
  readonly seats: readonly PlayerId[];              // public, index = seat
  readonly turn: number;                            // public, index into seats
  readonly direction: 1 | -1;                       // public
  readonly phase: Phase;                            // public
  readonly scores: Readonly<Record<PlayerId, number>>; // public
  readonly pendingDraw: number;                     // public
  readonly turnDeadline: number | null;             // public (epoch ms)
  readonly appliedMoveIds: readonly string[];       // public, last 24
}
```

### Engine signature (pure, deterministic, the authority)

```ts
// lib/engine/core.ts
export type Move =
  | { t: 'play';  card: CardId; declare?: string }
  | { t: 'draw' }
  | { t: 'pass' };

export interface EngineEvent {
  kind: string;
  public: Record<string, unknown>;
  private: Record<PlayerId, Record<string, unknown>>;
}

export type ApplyResult =
  | { ok: true;  state: FullState; events: EngineEvent[]; nextStatus?: 'active' | 'finished' }
  | { ok: false; code: RejectionCode; message: string };

/** THE authority. Pure: same inputs → same outputs, always. */
export function applyMove(
  state: FullState,
  actor: PlayerId,
  move: Move,
  now: number            // injected — never read the clock inside
): ApplyResult;

export function initialState(
  seats: PlayerId[],
  seed: string,
  config: GameConfig
): FullState;
```

Determinism rules, enforced by lint (`no-restricted-globals`) in `lib/engine/**`:
- No `Math.random()`, no `Date.now()`, no `crypto`, no `Set`/`Map` iteration order dependence, no `Object.keys` on player-keyed maps without sorting.
- All randomness draws from `state.rng` via a seeded counter PRNG (xoshiro128** or SplitMix32 over `sha256(seed + ':' + cursor)`); each draw returns `[value, nextCursor]`.
- **Shuffle happens exactly once, server-side, inside `initialState`**, never on a client.

**Provable fairness (cheap, worth doing):** at `start` the server generates `seed` (32 random bytes), stores it, and publishes `seed_commit = sha256(seed)` in every player's view. When the room reaches `finished`, `seed` is revealed via `GET /api/rooms/:code/reveal`. Any player can replay the whole game from `seed` + the public event log and verify the deck was never re-stacked mid-game. This converts "trust the server" into "verify the server."

---

## 5. Concurrency control — the exact mechanism

Two independent problems with two independent mechanisms. Do not conflate them.

### 5a. Two players acting at once → optimistic CAS on `rooms.version`, serialized by a row lock

The request path is: read → compute in TS → commit atomically. Because the engine is TypeScript, it cannot run inside the database transaction, so the read and the write are separate round trips. That gap is closed by compare-and-swap.

```
1. SELECT id, version, state, status FROM rooms WHERE upper(code)=$1     → (N, S)
2. result = applyMove(S, actor, move, now)          [pure TS, no I/O]
3. RPC apply_move(..., p_expected_version := N, p_next_state := result.state, ...)
   Inside one transaction: SELECT ... FOR UPDATE → checks → INSERT → UPDATE → realtime.send()
4. If RPC returns status='stale', GOTO 1. Budget: 3 attempts, then 409 CONFLICT.
```

`SELECT … FOR UPDATE` is what makes this airtight. If two requests race, the second **blocks** on the row lock; when it wakes, `version` is `N+1`, its `p_expected_version = N` no longer matches, and it gets `stale` and retries against fresh state. There is no lost-update window. No advisory locks needed, no serializable isolation needed.

```sql
create or replace function public.apply_move(
  p_room_id          uuid,
  p_client_move_id   text,
  p_player_id        uuid,
  p_expected_version integer,
  p_move             jsonb,
  p_next_state       jsonb,
  p_events           jsonb,      -- [{kind, public, private}, ...]
  p_next_status      text        -- NULL = unchanged
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room  public.rooms;
  v_prior public.room_moves;
  v_seq   integer;
  v_ev    jsonb;
begin
  -- Serializes concurrent writers for this room.
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    return jsonb_build_object('status','not_found');
  end if;

  -- Idempotent replay: a repeat of a move we already decided returns the
  -- SAME answer, without touching state.
  select * into v_prior from public.room_moves
   where room_id = p_room_id and client_move_id = p_client_move_id;
  if found then
    return jsonb_build_object(
      'status','duplicate',
      'accepted', v_prior.accepted,
      'version',  coalesce(v_prior.result_version, v_room.version),
      'rejection_code', v_prior.rejection_code);
  end if;

  if v_room.version <> p_expected_version then
    return jsonb_build_object('status','stale','version', v_room.version);
  end if;

  if v_room.status not in ('lobby','active') then
    return jsonb_build_object('status','closed','room_status', v_room.status);
  end if;

  v_seq := v_room.seq;
  for v_ev in select value from jsonb_array_elements(p_events) loop
    v_seq := v_seq + 1;
    insert into public.room_events
      (room_id, seq, kind, actor_player_id, public_payload, private_payloads)
    values
      (p_room_id, v_seq, v_ev->>'kind', p_player_id,
       coalesce(v_ev->'public',  '{}'::jsonb),
       coalesce(v_ev->'private', '{}'::jsonb));
  end loop;

  update public.rooms
     set state       = p_next_state,
         version     = version + 1,
         seq         = v_seq,
         status      = coalesce(p_next_status, status),
         updated_at  = now(),
         expires_at  = now() + interval '24 hours',
         started_at  = case when p_next_status = 'active'   and started_at  is null
                            then now() else started_at  end,
         finished_at = case when p_next_status = 'finished'
                            then now() else finished_at end
   where id = p_room_id;

  insert into public.room_moves
    (room_id, client_move_id, player_id, move, accepted, result_version)
  values
    (p_room_id, p_client_move_id, p_player_id, p_move, true, p_expected_version + 1);

  -- Doorbell, inside the same transaction. No publish-after-commit gap.
  perform realtime.send(
    jsonb_build_object('kind','state','version', p_expected_version + 1, 'seq', v_seq),
    'signal',
    'room:' || upper(v_room.code),
    true                                   -- private channel
  );

  return jsonb_build_object('status','ok','version', p_expected_version + 1, 'seq', v_seq);
end $$;

revoke all on function public.apply_move from public, anon, authenticated;
```

**Rejections are also recorded** (so a retried illegal move gets the same answer, not a second error path), via a tiny sibling:

```sql
create or replace function public.record_rejection(
  p_room_id uuid, p_client_move_id text, p_player_id uuid,
  p_move jsonb, p_code text
) returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.room_moves
    (room_id, client_move_id, player_id, move, accepted, rejection_code)
  values (p_room_id, p_client_move_id, p_player_id, p_move, false, p_code)
  on conflict (room_id, client_move_id) do nothing;
$$;
```

**Stale-view policy.** CAS uses the *server-read* `version` (`N`), not the client's. The client's `baseVersion` is used for one soft check: if `clientBaseVersion < N` and the move's descriptor is flagged `requiresFreshView` (e.g. "play the card matching the discard top" — the top may have changed under them), reject with `STALE_VIEW` and return a fresh snapshot. For turn-based play this almost never fires, because only the turn-holder can act.

**Retry budget.** 3 attempts with 0/25/75 ms jitter. On exhaustion return `409 CONFLICT` with the current snapshot; the client resyncs and the human taps again. With 2–5 players and one legal actor at a time, measured contention should be ~0.

### 5b. Double-tap / double-submit → four layers, two of which are guarantees

| Layer | Mechanism | Nature |
|---|---|---|
| 1 | Button `disabled` while a move is in flight | UX only |
| 2 | `useRef` intent guard: one `clientMoveId` is minted per *intent* at press time and reused for retries | UX only |
| 3 | **`PRIMARY KEY (room_id, client_move_id)`** — a second arrival returns `status='duplicate'` with the first attempt's stored outcome | **Guarantee** |
| 4 | **Engine legality** — the card is no longer in hand / it is no longer your turn | **Guarantee** |

Layer 3 is what makes retries safe *and* makes network-loss recovery correct: a client that never saw its POST response can retry the identical `clientMoveId` and get the original outcome rather than double-playing.

```ts
// client: one id per intent, survives retries
const inflight = useRef<Map<string, string>>(new Map());
function moveId(intentKey: string) {
  let id = inflight.current.get(intentKey);
  if (!id) { id = crypto.randomUUID(); inflight.current.set(intentKey, id); }
  return id;
}
// intentKey for "play H7 on turn 12" = `play:H7:${view.version}`
```

**Server-side rate limit** as a backstop against a scripted client: 10 moves / 10 s per `(room_id, player_id)`, enforced by a counted insert against a small `rate_limits` table (or Upstash if present). Exceed → `429 RATE_LIMITED`. This is abuse control, not correctness.

---

## 6. The redaction boundary

This is the security perimeter. It lives in **one file**, is marked server-only, and is **a whitelist that constructs the view from nothing** — never a blacklist that deletes fields from a clone. Blacklists rot the moment someone adds a field to `FullState`.

```ts
// lib/engine/redact.ts
import 'server-only';
```

### Classification — every field of `FullState` must appear here

| Field | Visibility | Rendered as |
|---|---|---|
| `rng.seed`, `rng.cursor` | **SERVER-ONLY** — never serialized to any client while the game is live | absent; `seed` revealed only at `finished` |
| `deck` | **SERVER-ONLY** — order is secret, contents are secret | `deckCount: number` |
| `hands[me]` | **OWNER-ONLY** | `you.hand: CardId[]` |
| `hands[other]` | **SERVER-ONLY as identities** | `opponents[i].handCount: number` |
| `discard` | public | `discardTop`, `discardCount` (full pile only if the game's rules make it public) |
| `seats`, `turn`, `direction`, `phase`, `scores`, `pendingDraw`, `turnDeadline` | public | verbatim |
| `appliedMoveIds` | public | verbatim (last 24) |

### The view type — what a client is *allowed* to know

```ts
export interface PlayerView {
  schema: 1;
  version: number;
  seq: number;
  status: 'lobby' | 'active' | 'finished' | 'abandoned';
  code: string;
  seedCommit: string;              // sha256(seed); the seed itself only when finished
  seed: string | null;

  you: {
    playerId: PlayerId;
    seat: number;
    name: string;
    isHost: boolean;
    hand: CardId[];                // ← the ONLY card identities in this payload
    legalMoves: Move[];            // computed server-side; UI need not re-derive rules
  };

  opponents: Array<{
    playerId: PlayerId;
    seat: number;
    name: string;
    handCount: number;             // count, never identities
    connected: boolean;
    lastSeenAt: number;
  }>;

  deckCount: number;               // count, never order
  discardTop: CardId | null;
  discardCount: number;
  turnSeat: number;
  direction: 1 | -1;
  phase: Phase;
  scores: Record<PlayerId, number>;
  pendingDraw: number;
  turnDeadline: number | null;
  appliedMoveIds: string[];        // lets a client confirm its own moves landed
  serverTime: number;              // for deadline clock skew correction
}

export function redact(
  full: FullState,
  room: RoomRow,
  players: RoomPlayerRow[],
  viewer: PlayerId
): PlayerView;
```

### Event redaction

Serving `GET /events?since=N` returns, per event:

```ts
{ seq, kind, actorSeat, payload: { ...e.public_payload, ...(e.private_payloads[viewer] ?? {}) } }
```

Never the whole `private_payloads` object. Concretely: a draw emits
`public: { seat: 2, count: 1 }` and `private: { "<drawer-uuid>": { cards: ["H7"] } }`.
Everyone learns seat 2 drew one card; only seat 2 learns it was H7.

### The test that actually prevents the bug

Property test, run in CI, gating merge:

```ts
// __tests__/redaction.leak.test.ts
test.prop([arbFullState(), arbViewerIndex()])('no foreign card identity leaks', (full, vi) => {
  const viewer = full.seats[vi % full.seats.length];
  const json = JSON.stringify(redact(full, room, players, viewer));

  const forbidden = new Set<string>([
    ...full.deck,
    ...Object.entries(full.hands)
        .filter(([p]) => p !== viewer)
        .flatMap(([, h]) => h),
  ]);
  // remove cards legitimately visible via the viewer's own hand / discard
  for (const c of full.hands[viewer] ?? []) forbidden.delete(c);
  for (const c of full.discard)            forbidden.delete(c);

  for (const card of forbidden) {
    expect(json).not.toContain(`"${card}"`);
  }
  expect(json).not.toContain(full.rng.seed);
});
```

Plus a structural guard test: `Object.keys(FullState)` is snapshotted, so **adding a field to `FullState` fails CI until someone classifies it** in the table above. This is the mechanism that keeps the whitelist honest over time.

### Two side channels to close

- **Response size.** All counts, no arrays of unknowns, so payload size does not vary with hidden content. No action needed beyond keeping it that way.
- **Client bundle.** `redact.ts` and `lib/store/**` import `'server-only'`, so an accidental client import is a build error, not a leak.

---

## 7. Reconnect and resync — the backgrounded phone

**What actually happens:** iOS Safari freezes timers and tears down WebSocket/SSE within seconds to a couple of minutes of backgrounding. After 5 minutes the socket is definitely dead and the JS heap may or may not have survived. `visibilitychange` fires on return; `online`/`offline` may or may not.

**Why this is easy for us:** the resync path is a plain idempotent `GET` that returns a complete redacted snapshot. There is no event replay required for *correctness* — only for animation polish.

### The exact sequence on `visibilitychange → visible`

```ts
async function resync(code: string) {
  setStatus('reconnecting');

  // 1. SUBSCRIBE FIRST, buffering. Ordering matters: subscribing after the
  //    fetch leaves a gap in which a change is missed entirely.
  const buffered: Signal[] = [];
  unsub = transport.subscribe(code, {
    onSignal: (s) => (snapshotLoaded ? handle(s) : buffered.push(s)),
    onStatus: setStatus,
  }, await mintCreds(code));

  // 2. Full snapshot. Always safe, always complete, always redacted.
  const snap = await fetchJSON(`/api/rooms/${code}/state`);
  snapshotLoaded = true;
  applySnapshot(snap);                       // clears ALL pending optimistic moves

  // 3. Drain the buffer, discarding anything already covered.
  for (const s of buffered) if (s.version > snap.version) handle(s);

  // 4. Cosmetic catch-up only. Gap too large → skip animation, just snap.
  const gap = snap.seq - lastSeenSeq;
  if (lastSeenSeq > 0 && gap > 0 && gap <= 50) {
    const { events } = await fetchJSON(`/api/rooms/${code}/events?since=${lastSeenSeq}`);
    replayForAnimation(events);              // never mutates authoritative view
    toast(`${gap} things happened while you were away`);
  } else if (gap > 50) {
    toast('Caught up — you missed a lot');
  }
  lastSeenSeq = snap.seq;

  // 5. Resume heartbeat.
  startHeartbeat(code);
  setStatus('open');
}
```

### Supporting rules

- **Heartbeat:** `POST /heartbeat` every 20 s while `document.visibilityState === 'visible'`. Stops when hidden. `connected = now() - last_seen_at < 45s`.
- **Belt-and-braces poll:** under *every* transport, a 10 s `GET /version` runs whenever the tab is visible. If it reports a version above `maxSeenVersion`, resync. This makes clause 1 of the transport contract (§3) true, and means a wedged WebSocket degrades to 10 s latency rather than to a frozen game.
- **Disconnect is not forfeiture.** The seat is held. `room_players.left_at` is set only by an explicit `POST /leave` or by the reaper.
- **Optional turn timer** (`config.turnTimeoutMs`, default off): `state.turnDeadline` is set when a turn begins. Enforcement is **lazy and client-triggered, not cron-triggered** — because Hobby cron is daily. Any request that reads a room (`/state`, `/version`, `/moves`) first checks `turnDeadline < now()` and, if so, applies an auto-`pass` through the same `apply_move` CAS path with `client_move_id = 'auto:' + version`. That id makes concurrent auto-passes from several clients idempotent: exactly one lands, the rest get `duplicate`.
- **Room ended while away:** snapshot returns `status: 'finished'` (with `seed` revealed) or `'abandoned'`; the UI routes to the results screen. `GET /state` on a hard-deleted room returns `410 ROOM_GONE`, distinct from `404 ROOM_NOT_FOUND`.
- **Token expiry:** realtime tokens are 30-minute JWTs. `mintCreds` is called on every resync, and `subscribe` schedules a silent re-mint at `expiresAt - 60s`.

---

## 8. Room lifecycle

### Codes

Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (32 chars — no `0/O`, `1/I/L`). Length 4 → 1,048,576 combinations. Generate with `crypto.randomInt`, insert, and on unique-violation (`23505`) retry up to 5 times, then escalate to length 5. Codes are unique **only among open rooms** (partial index), so they recycle naturally. Rooms are addressed case-insensitively (`upper(code)`).

Brute-force guessing is the real risk with a 4-char code: 6 join attempts per IP per minute, and a room in `lobby` for more than 15 minutes with no second player auto-abandons.

### States

```
                POST /rooms
                    │
                    ▼
   ┌────────────┐  POST /join (2..5)   ┌────────────┐
   │   lobby    │◄────────────────────►│   lobby    │
   └─────┬──────┘                      └────────────┘
         │ POST /start  (host only, ≥2 seated)
         │  → shuffle with fresh seed, publish seed_commit
         ▼
   ┌────────────┐   POST /moves  (CAS loop)
   │   active   │◄──────────────┐
   └─────┬──────┘───────────────┘
         │ engine returns nextStatus='finished'
         ▼
   ┌────────────┐          ┌──────────────┐
   │  finished  │          │  abandoned   │◄── lazy expiry or all players left
   └─────┬──────┘          └──────┬───────┘
         │ seed revealed          │
         └────────► hard DELETE ◄─┘   (24 h after terminal state)
```

### Transitions in detail

**Create** — `POST /api/rooms`. Mints a player identity if absent, generates a code, generates `seed` + `seed_commit`, inserts `rooms` with `status='lobby'` and a `phase:'lobby'` `FullState`, inserts the creator as seat 0 / `is_host=true`. Rate limit: 5 creates per player per hour.

**Join** — `POST /api/rooms/:code/join`. Inside a `SECURITY DEFINER` function so seat assignment is atomic:

```sql
create or replace function public.join_room(
  p_code text, p_player_id uuid, p_name text, p_max_players int
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_room public.rooms; v_seat int; v_existing public.room_players;
begin
  select * into v_room from public.rooms
    where upper(code)=upper(p_code) and status in ('lobby','active') for update;
  if not found then return jsonb_build_object('status','not_found'); end if;

  -- Rejoin is idempotent: same player, same seat, no matter how many taps.
  select * into v_existing from public.room_players
    where room_id=v_room.id and player_id=p_player_id;
  if found then
    update public.room_players set last_seen_at=now(), left_at=null,
           display_name=coalesce(nullif(p_name,''), display_name)
      where room_id=v_room.id and player_id=p_player_id;
    return jsonb_build_object('status','rejoined','seat',v_existing.seat,
                              'room_id',v_room.id);
  end if;

  if v_room.status <> 'lobby' then
    return jsonb_build_object('status','in_progress');   -- no late joins
  end if;

  select coalesce(min(s), -1) into v_seat from (
    select generate_series(0, p_max_players-1) as s
    except select seat from public.room_players where room_id=v_room.id and left_at is null
  ) q;
  if v_seat < 0 then return jsonb_build_object('status','full'); end if;

  insert into public.room_players (room_id, player_id, seat, display_name)
  values (v_room.id, p_player_id, v_seat, p_name);

  update public.rooms set version=version+1, updated_at=now(),
         expires_at=now()+interval '24 hours' where id=v_room.id;

  perform realtime.send(
    jsonb_build_object('kind','presence','version',v_room.version+1,'seq',v_room.seq),
    'signal', 'room:'||upper(v_room.code), true);

  return jsonb_build_object('status','joined','seat',v_seat,'room_id',v_room.id);
end $$;
```

Note `min(s)` over `generate_series EXCEPT taken` — seats are compacted, so a player who leaves the lobby frees their seat for the next joiner. Once `active`, seats are frozen.

**Start** — `POST /api/rooms/:code/start`. Host only, `status='lobby'`, 2–5 seated players. Calls `initialState(seats, seed, config)` — this is where the single shuffle happens — then commits through `apply_move` with `p_expected_version` from the read and `p_next_status='active'`. Using the same CAS path means a double-tapped Start cannot deal twice.

**Abandonment** — three distinct triggers:
1. Explicit `POST /leave`. In `lobby`, frees the seat; if the host leaves, host passes to the lowest remaining seat; if the last player leaves, room → `abandoned`. In `active`, the seat is kept but flagged `left_at`; the engine auto-passes that seat's turns. If seated players with `left_at IS NULL` drops below 2, room → `finished` with remaining scores.
2. **Lazy expiry** — every room read checks `expires_at < now()` and, if so, transitions to `abandoned` before responding. **This is the primary mechanism**, because Hobby cron cannot run more than once a day. `expires_at` is pushed forward 24 h by every accepted move and every join.
3. Stale lobby — `status='lobby'` and `created_at < now() - 15 min` and fewer than 2 players → `abandoned` on next read.

**Cleanup** — `GET /api/cron/reap`, one daily Vercel cron. Authenticated by `CRON_SECRET` (Vercel sends `Authorization: Bearer $CRON_SECRET`).

```json
// vercel.json
{ "crons": [{ "path": "/api/cron/reap", "schedule": "0 4 * * *" }] }
```

```sql
-- 1. mark expired
update public.rooms set status='abandoned', updated_at=now()
 where status in ('lobby','active') and expires_at < now();
-- 2. hard delete terminal rooms older than a day (cascades to children)
delete from public.rooms
 where status in ('finished','abandoned') and updated_at < now() - interval '24 hours';
-- 3. trim event logs of long-running rooms
delete from public.room_events e
 using public.rooms r
 where e.room_id = r.id and e.seq < r.seq - 500;
```

This cron doubles as the Supabase-Free keep-alive that prevents the 7-day inactivity pause. If you move to Pro, change the schedule to `*/15 * * * *` and the lazy checks become a redundant safety net rather than the primary mechanism.

---

## 9. Player identity without signup

**Mechanism: a signed, HttpOnly first-party cookie carrying a random UUID.** No account, no email, no OAuth, no third party.

```ts
// lib/identity.ts
import 'server-only';
import { cookies } from 'next/headers';

const COOKIE = 'pid';
const MAX_AGE = 60 * 60 * 24 * 60;   // 60 days

function sign(id: string) {
  const mac = createHmac('sha256', process.env.SESSION_SECRET!)
    .update(id).digest('base64url');
  return `${id}.${mac}`;
}

function verify(raw: string): string | null {
  const i = raw.lastIndexOf('.');
  if (i < 0) return null;
  const [id, mac] = [raw.slice(0, i), raw.slice(i + 1)];
  const expect = createHmac('sha256', process.env.SESSION_SECRET!)
    .update(id).digest('base64url');
  return timingSafeEqual(Buffer.from(mac), Buffer.from(expect)) ? id : null;
}

/** Read-only. Safe in any handler. */
export async function currentPlayerId(): Promise<string | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  return raw ? verify(raw) : null;
}

/** Mints on first use. Only callable from route handlers / server actions. */
export async function ensurePlayerId(): Promise<string> {
  const existing = await currentPlayerId();
  if (existing) return existing;
  const id = crypto.randomUUID();
  (await cookies()).set(COOKIE, sign(id), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', path: '/', maxAge: MAX_AGE,
  });
  return id;
}
```

Properties and their consequences:

- **HttpOnly** — page JS cannot read or forge the identity. The client learns its own id only from `PlayerView.you.playerId`.
- **HMAC-signed** — a player cannot edit the cookie to impersonate another seat. (A random 128-bit UUID is already unguessable; the HMAC also makes tampering detectable and lets us rotate `SESSION_SECRET` to invalidate everything at once.)
- **First-party, `SameSite=Lax`** — no third-party-cookie problems, works in Safari/iOS private mode for the session.
- **`ensurePlayerId` is called by exactly two routes** (`POST /rooms`, `POST /rooms/:code/join`), so a bot scraping GETs never mints identities.

Edge cases, decided:

| Situation | Behaviour |
|---|---|
| Two tabs, same phone | Same `playerId` → same seat. Both tabs show the same hand and stay in sync. Accepted and correct. |
| Cleared cookies mid-game | New identity, seat lost. Mitigation: after joining, write `{code, playerId}` to `localStorage`; on a cookie-less visit to `/room/:code`, offer "Reclaim seat" which re-signs the stored `playerId` **only if** it matches a `room_players` row whose `last_seen_at` is stale by >60 s. Explicitly a convenience with a known weakness (anyone holding the id can claim the seat) — acceptable for an anonymous party game, and it must never be extended to rooms in `finished` state. |
| Local dev, many seats in one browser | `?asSeat=N` query override, gated on `NODE_ENV !== 'production'`, which swaps the cookie for a deterministic per-seat UUID. |
| Optional upgrade later | Add Supabase Auth and a `player_identities(player_id, auth_user_id)` link table. Nothing above changes. |

**Room-scoped realtime token.** For the `supabase` transport we must not hand the browser anything broadly scoped. `POST /api/rooms/:code/realtime-token` verifies the caller is seated in that room, then signs a 30-minute JWT with `SUPABASE_JWT_SECRET`:

```json
{ "sub": "<playerId>", "role": "authenticated",
  "room": "ABCD", "exp": 1757000000, "iat": 1756998200 }
```

Passed to `supabase.realtime.setAuth(token)`. The `realtime.messages` SELECT policy can be tightened to `realtime.topic() = 'room:' || (auth.jwt() ->> 'room')` so a token grants exactly one room's channel. Even so: the channel carries nothing (§0), so this is defence in depth, not the defence.

---

## 10. API route handlers

All under `app/api/`. Node runtime (`export const runtime = 'nodejs'`) — Edge is not needed and the service-role client is happier on Node. Every response uses one envelope:

```ts
type Ok<T>  = { ok: true } & T;
type Err    = { ok: false; error: { code: ErrorCode; message: string;
                                   version?: number; view?: PlayerView } };

type ErrorCode =
  | 'ROOM_NOT_FOUND' | 'ROOM_GONE' | 'ROOM_FULL' | 'ROOM_IN_PROGRESS'
  | 'ROOM_FINISHED'  | 'NOT_SEATED' | 'NOT_HOST' | 'NOT_YOUR_TURN'
  | 'ILLEGAL_MOVE'   | 'STALE_VIEW' | 'CONFLICT' | 'RATE_LIMITED'
  | 'BAD_REQUEST'    | 'NOT_ENOUGH_PLAYERS' | 'INTERNAL';
```

**Rejection responses carry the fresh view.** `ILLEGAL_MOVE`, `NOT_YOUR_TURN`, `STALE_VIEW` and `CONFLICT` all include `error.view`, so the client reconciles in one round trip instead of a rejection-then-refetch.

| # | Route | Method | Request | Success response | Errors |
|---|---|---|---|---|---|
| 1 | `/api/me` | GET | — | `{ ok, playerId: string \| null }` | — |
| 2 | `/api/rooms` | POST | `{ name: string; config?: GameConfig }` | `201 { ok, code, roomId, playerId, seat: 0, view }` | `BAD_REQUEST`, `RATE_LIMITED` |
| 3 | `/api/rooms/[code]/join` | POST | `{ name: string }` | `{ ok, roomId, seat, playerId, rejoined: boolean, view }` | `ROOM_NOT_FOUND`, `ROOM_FULL`, `ROOM_IN_PROGRESS`, `RATE_LIMITED` |
| 4 | `/api/rooms/[code]/start` | POST | `{ clientMoveId: string }` | `{ ok, version, view }` | `NOT_HOST`, `NOT_ENOUGH_PLAYERS`, `ROOM_IN_PROGRESS`, `CONFLICT` |
| 5 | `/api/rooms/[code]/moves` | POST | `{ clientMoveId: string; baseVersion: number; move: Move }` | `{ ok, version, seq, view, events: RedactedEvent[] }` | `NOT_SEATED`, `NOT_YOUR_TURN`, `ILLEGAL_MOVE`, `STALE_VIEW`, `CONFLICT`, `ROOM_FINISHED`, `RATE_LIMITED` |
| 6 | `/api/rooms/[code]/state` | GET | — | `{ ok, view: PlayerView }` | `ROOM_NOT_FOUND`, `ROOM_GONE`, `NOT_SEATED` |
| 7 | `/api/rooms/[code]/version` | GET | — | `{ ok, version, seq, status }` | `ROOM_NOT_FOUND`, `ROOM_GONE` |
| 8 | `/api/rooms/[code]/events` | GET | `?since=<seq>&limit=<≤100>` | `{ ok, events: RedactedEvent[], seq, truncated: boolean }` | `NOT_SEATED`, `ROOM_NOT_FOUND` |
| 9 | `/api/rooms/[code]/heartbeat` | POST | — | `{ ok, version, seq }` | `NOT_SEATED` |
| 10 | `/api/rooms/[code]/leave` | POST | — | `{ ok, status }` | `NOT_SEATED` |
| 11 | `/api/rooms/[code]/realtime-token` | POST | — | `{ ok, transport: 'supabase', token, expiresAt }` or `{ ok, transport: 'poll' \| 'local', token: null }` | `NOT_SEATED` |
| 12 | `/api/rooms/[code]/reveal` | GET | — | `{ ok, seed, seedCommit, events: RedactedEvent[] }` | `ROOM_FINISHED` required — `409` if still active |
| 13 | `/api/rooms/[code]/stream` | GET | SSE (`text/event-stream`) | `data: {"kind":"state","version":N,"seq":M}` | Optional. Only served under `local`/`poll` for demos; see caveat |
| 14 | `/api/cron/reap` | GET | `Authorization: Bearer $CRON_SECRET` | `{ ok, expired, deleted, trimmed }` | `401` |

Notes:
- **Route 7 is the polling hot path.** Keep it a single indexed `SELECT version, seq, status`. Set `Cache-Control: no-store`.
- **Route 13 (SSE) is optional and documented as such.** It dies at Vercel's 300 s max duration and must send a comment keepalive (`: ping\n\n`) every 20 s to survive proxies. It holds one function instance per connected player for its lifetime. Under `poll` it is strictly worse than client polling; ship it only if you want a nicer local-dev experience, and never as the production path.
- Codes are matched case-insensitively; `[code]` is uppercased and validated against the alphabet regex before any DB call.

### `POST /moves` — the reference handler

```ts
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const playerId = await currentPlayerId();
  if (!playerId) return err(401, 'NOT_SEATED', 'No identity');

  const body = MoveRequest.safeParse(await req.json());   // zod
  if (!body.success) return err(400, 'BAD_REQUEST', 'Malformed move');
  const { clientMoveId, baseVersion, move } = body.data;

  if (!(await rateLimit(`mv:${code}:${playerId}`, 10, 10_000)))
    return err(429, 'RATE_LIMITED', 'Slow down');

  for (let attempt = 0; attempt < 3; attempt++) {
    const room = await store.getRoomByCode(code);          // also performs lazy expiry
    if (!room)                    return err(404, 'ROOM_NOT_FOUND', 'No such room');
    if (room.status === 'finished') return errView(409, 'ROOM_FINISHED', room, playerId);

    const players = await store.getPlayers(room.id);
    if (!players.some(p => p.player_id === playerId))
      return err(403, 'NOT_SEATED', 'You are not in this room');

    // Soft stale check, only for moves that depend on a fresh public view.
    if (requiresFreshView(move) && baseVersion < room.version)
      return errView(409, 'STALE_VIEW', room, playerId);

    const result = applyMove(room.state, playerId, move, Date.now());   // pure
    if (!result.ok) {
      await store.recordRejection(room.id, clientMoveId, playerId, move, result.code);
      return errView(422, result.code, room, playerId);
    }

    const rpc = await store.applyMove({
      roomId: room.id, clientMoveId, playerId,
      expectedVersion: room.version,
      move, nextState: result.state, events: result.events,
      nextStatus: result.nextStatus ?? null,
    });

    if (rpc.status === 'stale') { await jitter(attempt); continue; }

    if (rpc.status === 'duplicate') {
      const fresh = await store.getRoomByCode(code);
      return rpc.accepted
        ? ok({ version: fresh!.version, seq: fresh!.seq,
                view: redact(fresh!.state, fresh!, players, playerId), events: [] })
        : errView(422, (rpc.rejection_code ?? 'ILLEGAL_MOVE') as ErrorCode, fresh!, playerId);
    }
    if (rpc.status === 'not_found') return err(404, 'ROOM_NOT_FOUND', 'No such room');
    if (rpc.status === 'closed')    return errView(409, 'ROOM_FINISHED', room, playerId);

    // Committed. Ring the doorbell for transports the DB can't reach.
    if (transport.id !== 'supabase') {
      void transport.publish(code, { kind: 'state', version: rpc.version, seq: rpc.seq })
                    .catch(e => console.error('publish failed', e));
    }

    return ok({
      version: rpc.version, seq: rpc.seq,
      view: redact(result.state, { ...room, version: rpc.version, seq: rpc.seq },
                   players, playerId),
      events: result.events.map(e => redactEvent(e, playerId)),
    });
  }
  const fresh = await store.getRoomByCode(code);
  return errView(409, 'CONFLICT', fresh!, playerId);
}
```

---

## 11. Optimistic UI and reconciliation

### Client state

```ts
interface PendingMove {
  clientMoveId: string;
  move: Move;
  baseVersion: number;
  sentAt: number;
  confidence: 'exact' | 'partial';   // 'partial' → involves hidden info
}

interface ClientState {
  confirmed: PlayerView | null;   // last server truth
  pending: PendingMove[];         // sent, unacknowledged
  projected: PlayerView | null;   // what actually renders
  status: ConnStatus;
}
```

`projected` is always **derived, never edited**: `projected = pending.reduce(step, confirmed)`. There is no code path that mutates `projected` directly, which is what keeps rollback trivial — you recompute instead of undoing.

### The client-side predictor

The client cannot run the authoritative engine, because it does not have the deck or opponents' hands. So the engine exports a second, weaker function over the *redacted* view:

```ts
// lib/engine/predict.ts  — pure, safe to bundle for the browser
export type Prediction =
  | { ok: true;  view: PlayerView; confidence: 'exact' }
  | { ok: true;  view: PlayerView; confidence: 'partial' }  // placeholders shown
  | { ok: false; code: RejectionCode };                     // locally illegal, never sent

export function predict(view: PlayerView, move: Move): Prediction;
```

| Move | Predictability | Rendered optimistically as |
|---|---|---|
| `play` a card from your hand | **exact** — determined entirely by your hand + public state | card leaves hand, lands on discard, turn advances |
| `pass` | **exact** | turn advances |
| `draw` | **partial** — the card's identity is hidden information | a face-down placeholder card slides in; `deckCount--`; `you.hand` gets a `"?"` sentinel that the reconcile replaces |
| any move failing local legality | `ok: false` | never sent; the tap is a no-op with a shake animation |

This is the honest boundary. Do not fake a drawn card's identity — a placeholder that resolves in ~150 ms reads as responsive; a card that changes its face reads as broken.

### Send and reconcile

```ts
async function submit(move: Move, intentKey: string) {
  const view = st.projected!;
  const pred = predict(view, move);
  if (!pred.ok) { shake(pred.code); return; }              // never leaves the device

  const p: PendingMove = {
    clientMoveId: moveId(intentKey),                       // §5b layer 2
    move, baseVersion: view.version, sentAt: Date.now(),
    confidence: pred.confidence,
  };
  push(p);                                                 // renders instantly

  try {
    const res = await fetch(`/api/rooms/${code}/moves`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientMoveId: p.clientMoveId,
                             baseVersion: p.baseVersion, move }),
    });
    const json = await res.json();

    if (json.ok) {
      commit(json.view, p.clientMoveId);                   // ACCEPTED
    } else if (json.error.view) {
      rollback(p.clientMoveId, json.error.view, json.error.code);   // REJECTED
    } else {
      await resync(code);                                  // no view supplied
    }
  } catch {
    // Network died. Do NOT roll back and do NOT re-send blindly.
    // Idempotency (§5b layer 3) makes one retry safe; otherwise let resync decide.
    markUnconfirmed(p.clientMoveId);
    scheduleRetryOnce(p);
  } finally {
    inflight.current.delete(intentKey);
  }
}

function commit(view: PlayerView, doneId: string) {
  st.confirmed = view;
  // Drop the acknowledged move AND anything the server already applied.
  st.pending = st.pending.filter(
    m => m.clientMoveId !== doneId && !view.appliedMoveIds.includes(m.clientMoveId));
  rebase();
}

function rollback(badId: string, view: PlayerView, code: RejectionCode) {
  st.confirmed = view;
  st.pending = st.pending.filter(m => m.clientMoveId !== badId);
  rebase();
  toast(messageFor(code));                                 // "Not your turn any more"
}

/** Re-derive projected from confirmed. Pending moves that no longer predict
 *  cleanly against the new truth are dropped and left to the server. */
function rebase() {
  let v = st.confirmed;
  const kept: PendingMove[] = [];
  for (const m of st.pending) {
    const p = predict(v!, m.move);
    if (!p.ok) continue;                                   // silently drop
    v = p.view; kept.push(m);
  }
  st.pending = kept;
  st.projected = v;
}
```

### Three details that make this feel right rather than merely correct

1. **`appliedMoveIds` in the view closes the lost-response hole.** A client whose POST response vanished into a dead cellular connection learns, from the next snapshot or doorbell-triggered fetch, that its move *did* land — because its `clientMoveId` appears in `view.appliedMoveIds` (last 24). It clears the pending move without a duplicate submit.
2. **Snapshot beats pending, always.** `applySnapshot` (used by resync, §7) **clears the entire pending list**. After a 5-minute background, local guesses are worthless; the server view is truth. This is the rule that prevents the ghost-card class of bug.
3. **The unconfirmed horizon.** A pending move older than 1200 ms gets a subtle spinner; older than 8 s triggers a `GET /state`. Never leave an optimistic move rendering indefinitely — a silently wrong board is worse than a visible spinner.

### Doorbell handling

```ts
function handle(s: Signal) {
  if (s.version <= maxSeenVersion) return;                 // contract clause 2
  maxSeenVersion = s.version;
  if (s.kind === 'closed') { void resync(code); return; }
  void refetchState();          // coalesced: at most one in flight, trailing edge
}
```

`refetchState` must be coalesced — a burst of signals during a multi-card combo must produce one GET, not five.

---

## 12. Build order

1. `lib/engine/*` — `FullState`, `initialState`, `applyMove`, `predict`, seeded PRNG. **Pure, 100 % unit-testable with zero infrastructure.** Write the determinism test (same seed + same move list → identical state hash) here.
2. `lib/engine/redact.ts` + the leak property test + the `FullState`-keys snapshot guard. **Do this before any transport work**; it is the security perimeter and it must exist before there is a way to serve state.
3. `lib/store/memory.ts` + `lib/realtime/local.ts` + all 14 routes. Now the whole game is playable in one browser with zero accounts. **This is the demo-ready milestone.**
4. `lib/store/postgres.ts` + the DDL + `apply_move` / `join_room` / `record_rejection`. Flip `GAME_STORE=postgres`, `GAME_TRANSPORT=poll`. Real multiplayer on real phones, still zero third-party realtime accounts. Run a concurrency test here: 5 parallel `POST /moves` with the same `baseVersion`, assert exactly one `200` and four sane rejections; then the same request 20× concurrently with an identical `clientMoveId`, assert `version` advances by exactly 1.
5. `lib/realtime/supabase.*` + the realtime-token route + the `realtime.messages` policy. Flip `GAME_TRANSPORT=supabase`. Latency drops from ~1.5 s to ~150 ms. Nothing else changes.

Each step is independently shippable and each leaves the app runnable.

---

## Sources

- [Supabase Realtime Limits](https://supabase.com/docs/guides/realtime/limits) · [Supabase Pricing](https://supabase.com/pricing) · [Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization) · [Broadcast](https://supabase.com/docs/guides/realtime/broadcast) · [Free Project Pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Pusher Channels pricing](https://pusher.com/channels/pricing/) · [Ably vs Pusher pricing comparison](https://ably.com/compare/ably-vs-pusher/pricing)
- [Ably pricing](https://ably.com/pricing) · [Ably platform pricing docs](https://ably.com/docs/platform/pricing)
- [Upstash Redis REST API](https://upstash.com/docs/redis/features/restapi) · [Upstash Redis API compatibility](https://upstash.com/docs/redis/overall/rediscompatibility) · [Upstash new pricing](https://upstash.com/blog/redis-new-pricing)
- [Redis on Vercel](https://vercel.com/docs/redis) · [Upstash joins the Vercel Marketplace](https://vercel.com/changelog/upstash-joins-the-vercel-marketplace) · [@vercel/kv on npm](https://www.npmjs.com/package/@vercel/kv)
- [Liveblocks limits](https://liveblocks.io/docs/platform/limits)
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [PartyKit is joining Cloudflare](https://blog.partykit.io/posts/partykit-is-joining-cloudflare/)
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations) · [Vercel WebSocket public beta](https://vercel.com/changelog/websocket-support-is-now-in-public-beta) · [Vercel Cron usage & pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)

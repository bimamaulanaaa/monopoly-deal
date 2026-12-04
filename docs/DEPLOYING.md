# Deploying

## Setting up Supabase

Five steps. Steps 1–4 are yours; step 5 verifies them.

### 1. Create a project

At [supabase.com](https://supabase.com) — the free tier is enough. Any region;
pick one near your players. Save the database password it gives you (we don't
need it for this app, but you'll want it later).

Wait for the project to finish provisioning (~2 minutes).

### 2. Run the migration

In the dashboard: **SQL Editor → New query**. Paste the entire contents of
`supabase/migrations/0001_init.sql` and press **Run**.

It creates:

| Object | Purpose |
| --- | --- |
| `rooms` table | one row per room: seats, state, version |
| `room_moves` table | replay guard, `PRIMARY KEY (code, client_move_id)` |
| `commit_room()` | the only write path — takes the row lock, checks the version |
| `touch_seat()` | presence, without bumping the version |
| `reap_rooms()` | lazy expiry of abandoned rooms |

It also enables row level security on both tables **with no policies**, which is
deliberate — see below.

You should see "Success. No rows returned".

### 3. Copy two values

Create `.env.local` in the project root (it is gitignored):

```
GAME_SECRET=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

Fill the two Supabase values from the dashboard:

| Where in the dashboard | Variable |
| --- | --- |
| Data API → Overview → **API URL** | `SUPABASE_URL` |
| Project Settings → API Keys → **`service_role`** | `SUPABASE_SERVICE_ROLE_KEY` |

The dashboard shows the API URL **with a `/rest/v1/` path**:

```
https://<your-ref>.supabase.co/rest/v1/     <- what the dashboard displays
https://<your-ref>.supabase.co              <- what SUPABASE_URL should be
```

`supabase-js` appends `/rest/v1` itself, so the path must not be included or
requests become `/rest/v1/rest/v1/...` and 404. The app strips it defensively
(and warns in the log) if you paste the full URL, so either form works — but the
origin is the correct value.

The `service_role` key bypasses row level security, so it is a full-access
credential. It is only ever read server-side in route handlers. **Never** rename
it with a `NEXT_PUBLIC_` prefix and never send it to a browser. If it leaks,
rotate it in the dashboard immediately.

Note: the `anon` / publishable key is **not needed**. The browser never talks to
Supabase directly.

### 4. Add a cookie secret

```bash
openssl rand -hex 32
```

Put the result in `GAME_SECRET`. In production the app refuses to sign identity
cookies without it, because a shared default would let anyone forge another
player's identity and take their seat.

### 5. Verify

With those variables set, the store contract suite runs against your real
database instead of skipping:

```bash
npm test
```

Look for the `supabase backend` group to **pass** rather than skip — 19 tests,
the same assertions the in-memory store must satisfy, including idempotency and
the no-lost-update concurrency check. If they pass, your schema and credentials
are correct.

Then restart the dev server so it picks up `.env.local`. On first request it
logs which backend is active:

```
[deal-cards] room store: supabase
```

### 6. Deploy

Set the same three variables in your host's environment. On Vercel: Project
Settings → Environment Variables. Then deploy as normal.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Tests still skip | `.env.local` not loaded — vitest reads it only on start; re-run `npm test` |
| `STORE_ERROR` / 503 | URL or key wrong, or the migration was not run |
| `function commit_room does not exist` | Step 2 did not complete; re-run the whole SQL file |
| Log says `room store: memory` | Both Supabase variables must be present; the app warns if only one is |
| Rooms vanish in production | The memory store is running — see the loud error in the server log |

## How the store is chosen

`getStore()` picks Supabase when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
are both present, and the in-memory store otherwise. It logs which one is active
on first use, warns if only one of the two Supabase variables is set, and prints
a loud error if the memory store is running in production without
`ALLOW_MEMORY_STORE=1`.

So local development needs no configuration at all, and misconfiguration is
noisy rather than silent.

## Why the rules did not move into SQL

The engine is TypeScript and stays that way. `commit_room` is a *transactional
commit*, not a rules engine:

1. the route handler reads `(version N, state)`
2. it runs the pure engine in Node to get the next state
3. `commit_room(expected_version = N, …)` takes the row lock with
   `SELECT … FOR UPDATE` and writes **only if** the version is still `N`

A concurrent writer that got there first leaves the loser with `status='stale'`,
which retries from step 1 — safe, because step 2 is pure. Three consecutive
losses return `409 CONFLICT` rather than looping forever.

Idempotency is a database constraint, not application logic: `room_moves` has
`PRIMARY KEY (code, client_move_id)`, so a retried submission of the same intent
cannot insert twice. The client mints one id per *intent*, not per HTTP attempt.

## Two details that are easy to get wrong

**Presence must not bump the version.** Every player polls constantly. If
refreshing "last seen" bumped `version`, each poll would look like a change and
trigger a full snapshot fetch from every other player — a self-sustaining
refetch storm. `touch_seat()` therefore writes `seats` and `updated_at` and
never touches `version`.

**RLS is enabled with zero policies, deliberately.** Browsers never query the
database; all access is service-role from route handlers, which bypasses RLS.
With RLS on and no policies, the `anon` key can read nothing — so even a leaked
anon key cannot dump anyone's hand or the deck order.

## Realtime

The transport is a doorbell: `GET /api/rooms/:code/version` returns only
`{version, started}` and never any game data. Clients poll it every 1.5s and
fetch the real snapshot only when the number changes.

That is why hidden information is safe *by construction* — even a fully observed
poll stream reveals nothing but "something happened". Moving to Supabase Realtime
later means replacing one function in `src/store/online.ts`, and it cannot
introduce a card leak because the channel carries no cards.

## Security properties worth keeping

- `src/game/view.ts` is the only path from `GameState` to a client. It builds
  `PlayerView` field by field as a **whitelist**, never by deleting secrets from
  a clone, so a new secret field cannot leak by omission. `view.test.ts` locks
  the `GameState` key list, so adding a field fails CI until it is classified.
- The deck order and the RNG seed never reach a live client. The seed's sha256
  is published at deal time and the seed itself only once the game is finished,
  so any player can replay the shuffle and verify the deck was never re-stacked.
- Move payloads are parsed with zod at the edge before reaching the engine.
- Validation rules (`planJoin`, `planStart`, `planMove`) live once in
  `src/server/room.ts` and are shared by both backends, so they cannot drift.

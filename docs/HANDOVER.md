# Deal Cards — Handover

**For whoever maintains this next, human or AI.**

Last verified: 2026-11-12. Everything below was checked against the working tree on
that date. Where a claim was reproduced by actually running code, it says so.

---

## 0. Read this before you touch a single character

1. **Commit everything first.** The entire game is untracked. See §1 — this is the
   one item with no undo.
2. **`npm test` writes to the live production database.** Blank the Supabase vars to
   run it offline. See §3.
3. **`npm run lint` is red on an untouched tree** (6 errors, exit 1). You did not
   break it. Never run `eslint --fix` — all four auto-fixable errors are inside test
   files, which are untracked. See §3.
4. **`docs/` is a plan, not a description.** `ARCHITECTURE.draft.md` says
   "implementation-ready" and describes a *different game*. `RETHEME-PLAN.md`
   describes work that was reverted. Trust the code. See §8.
5. **There are live bugs.** Four confirmed, one of them a UI softlock a player can
   hit in a normal game. See §7 — do not assume a green suite means a correct engine.
6. **Several things look like dead code and are load-bearing.** Each one is a bug
   that already shipped once and was fixed the hard way. See §6.

---

## 1. The project is not in version control

```
$ git log --oneline
8b1c1af Initial commit from Create Next App

$ git ls-files | wc -l
19          # all create-next-app scaffold

$ git remote -v
(empty)
```

`src/game`, `src/server`, `src/store`, `src/components`, `src/lib`, `src/app/api`,
`src/app/r`, `docs/`, `supabase/` and `vitest.config.mts` are **untracked**, with no
remote. ~12,300 lines of TypeScript exist only in this one working tree, on one Mac.

| Command | game source | `.env.local` | `.vercel/` |
|---|---|---|---|
| `git clean -fd` | **destroyed** | survives | survives |
| `git clean -fdx` | **destroyed** | **destroyed** | **destroyed** |
| `git stash -u` | stashed (recoverable, tree looks empty) | survives | survives |
| `git reset --hard` | survives (untracked) | survives | survives |

`git reset --hard` is not the dangerous one here. **`git clean` is.**

### Do this first

```bash
cd ~/projects/deal-cards
git status --ignored --short | grep -E '\.env|\.vercel'   # must show '!!' (ignored)
git add -A
git status --short                                        # confirm no .env.local, no .vercel/
git commit -m "Deal Cards: rules engine, server, client, migrations and docs"
```

`.gitignore` already covers `.env*` (line 34) and `.vercel` (line 37) **in the
committed version**, so `git add -A` is safe — but run the check anyway. Then create
a remote and push; a local-only commit still dies with the laptop.

The owner does not want AI attribution lines in commit messages.

---

## 2. What this is, and its current state

A Monopoly-Deal-style card game. Mobile-first, portrait, playable four ways:
pass-and-play on one device, solo vs bots, an interactive tutorial, and online
multiplayer with room codes.

**Live at https://deal-cards-two.vercel.app** — this is the public production alias
and the only shareable URL. Per-deployment Vercel URLs are behind Deployment
Protection and return 302 to an SSO login. Verified 2026-11-12: the alias returns
200 and `POST /api/rooms` round-trips through Supabase and creates a room.

Stack: Next.js 16.3.4 (App Router) · React 19.2.8 · TypeScript 5 · Tailwind v4
(`@theme` tokens in `globals.css`, no config file) · zustand · zod ·
Supabase Postgres · deployed on Vercel. Node v26 / npm 11 on the owner's machine.

---

## 3. Commands — what works, and what lies

```bash
npm install
npm run typecheck    # tsc --noEmit            GREEN — this is your real gate
npm run build        # next build              GREEN — typechecks, does NOT lint
npm run lint         # bare `eslint`           RED (exit 1), pre-existing
npm test             # vitest run              NETWORKED — see below
npm run dev          # next dev, port 3000
```

### `npm test` is not hermetic

`vitest.config.mts` hand-parses `.env.local` and injects it (deliberately — the
comment explains that a silently-skipped Supabase suite "looks exactly like
everything is fine"). On the owner's machine that means the 28-test Supabase
contract suite runs **against the live production database**, writing real rooms.
They expire via the 6h TTL in `src/server/room.ts`, but it is still production.

```bash
# offline, deterministic, 0.4s — use this while developing
SUPABASE_URL= SUPABASE_SERVICE_ROLE_KEY= npx vitest run
#   -> 214 passed | 28 skipped (242)

# full suite including live DB — ~45s, network-dependent
npm test
#   -> 241 passed | 1 skipped (242)
```

**The "241 passing" figure conflates two very different things.** 213 tests are pure
and deterministic; 28 are live integration tests against a third-party service. If
Supabase is slow, paused, or rate-limiting, the suite fails for reasons that have
nothing to do with your change. On 2026-11-12 it returned `ECONNRESET` under
repeated runs.

> **Changed 2026-11-12:** the Supabase describe block now carries
> `{ timeout: 60_000 }` (`src/server/store.test.ts`). Only one test had an explicit
> timeout before; the other 27 used vitest's 5s default while doing several HTTP
> round trips each, so the same commit passed in October and timed out in November.
> The memory store deliberately keeps the strict 5s default.

### `npm run lint` is red and nothing enforces it

`"lint": "eslint"` — bare, no path, so it lints the whole tree including tests and
`vitest.config.mts`. 16 problems, 6 errors, exit 1:

| File:line | Rule |
|---|---|
| `src/components/GameTable.tsx:126` | `react-hooks/set-state-in-effect` |
| `src/components/TutorialCoach.tsx:25` | `react-hooks/set-state-in-effect` |
| `src/game/hints.test.ts:20`, `:57`, `:79` | `prefer-const` |
| `src/game/view.test.ts:91` | `prefer-const` |

`next build` does **not** run ESLint (Next 16 dropped it), and `npx next lint` no
longer exists. So: **types are enforced by the build, lint is enforced by nobody.**

The two `set-state-in-effect` errors are load-bearing code, not sloppiness:
`GameTable.tsx:126` is a deliberate after-mount `localStorage` read, and
`TutorialCoach.tsx:25` is the tutorial's forward-only step advance.

### Node version is unrecorded

No `engines`, no `.nvmrc`, no `.node-version`. `vitest@5` requires
`^22.12.0 || ^24.0.0 || >=26.0.0` — **Node 20 LTS is excluded.** The owner runs Node
v26. Add `"engines": { "node": ">=22.12.0" }` and an `.nvmrc` in the first commit.

---

## 4. Architecture in one page

**The rules live in exactly one place.** `src/game/engine.ts` is a pure reducer:

```ts
applyMove(prev: GameState, submitted: SubmittedMove): MoveResult
```

It `structuredClone`s `prev`, mutates the copy, and returns a discriminated result.
An illegal move is a normal return value, not a throw. `prev` is never mutated —
callers depend on that (the client predicts optimistically against it; the Supabase
store retries a CAS against it).

**Everything is serializable.** `GameState` holds `CardId` strings and one RNG string,
never objects, Dates, Maps or Sets — it crosses the network and is persisted as
Postgres `jsonb`. Card data lives in a frozen registry built once at module load.

**All randomness flows through `state.rngState`** (mulberry32, counter stored base-36
so it survives JSON). The server publishes `sha256(seed)` at deal time and the seed
itself at game end, so any player can replay the shuffle and prove the deck was never
re-stacked.

**One redaction boundary.** `src/game/view.ts` is the only path from `GameState` to a
client. `PlayerView` is built field-by-field as a **whitelist**, never a clone with
secrets deleted — so a new secret field fails closed. Local play uses the same
`redact()` path as online play, so the UI has exactly one data contract.

**Transport is a doorbell.** `GET /api/rooms/:code/version` returns only
`{version, started}` — zero game data. Clients poll it every 1.5s and fetch the real
snapshot only when the number changes, with a 10s full resync as a backstop. Hidden
information is safe by construction: a fully observed poll stream reveals nothing but
"something happened". There is **no** WebSocket/Realtime code, despite what
`ARCHITECTURE.draft.md` says.

**Writes are optimistic CAS.** Read `(version N, state)` → run the pure engine in
Node → `commit_room(expected_version = N, …)` takes a row lock with
`SELECT … FOR UPDATE` and writes only if the version is still `N`. A loser gets
`stale` and retries from the read (safe, because the engine is pure). Three losses
return 409. Retry budget is 3.

**Idempotency is a database constraint**, not application logic: `room_moves` has
`PRIMARY KEY (code, client_move_id)`. The client mints one id per *intent*, not per
HTTP attempt.

**Presence must never bump `version`.** `touch_seat()` writes `seats` and `updated_at`
only. If it bumped the version, every poll would look like a change and trigger a
refetch storm from every other player.

**Chat cannot affect the game.** Messages live in a `jsonb` column the engine never
reads. They do bump `version`, so they ride along on the existing poll.

---

## 5. Invariants

| Invariant | Guarded by |
|---|---|
| `applyMove` never mutates `prev` | `engine.test.ts` "never mutates the state it was given" |
| `version` += 1 per accepted move, 0 on rejection | `engine.test.ts` "bumps version by exactly one" |
| Only `pay`, `justSayNo`, `discard` are legal while `pending` is set | the allow-list in `applyMove`; add a mid-pending move there, don't work around it |
| `PlayerView` never carries a foreign hand, the deck order, or the RNG state | `view.test.ts` key snapshot + id-substring leak test |
| Presence does not bump `version` | `store.contract.ts` |
| Replay check runs **before** the engine | `store.contract.ts` |
| All 106 card ids are conserved | **intended but NOT held — see §7** |
| The engine is deterministic | **true today, but no test actually guards it.** `rng.test.ts` only tests `rng.ts` against itself; `engine.test.ts:82` never calls `applyMove`. Adding `Math.random()` inside `applyMove` would leave every cited test green. |

---

## 6. Code that looks wrong and is not

Each of these is a bug that already shipped once. A tidy-up pass reintroduces them.

- **`engine.ts` — `c.isMultiWild ? c.groups[0] : c.groups[0]`.** Both branches
  identical. Deleting it is behaviour-neutral *today*, but it is the author's
  unfinished marker: every wild acquired by steal or payment lands in `groups[0]`,
  which for a multi-wild is always `brown` — bypassing the "a multi-wild may only
  join a group you already hold" rule enforced elsewhere.

- **`engine.ts` — `PLAY_CONSUMING.has(move.type) && state.playsRemaining === before`.**
  The second conjunct is always true. It is the contract that *no play handler may
  adjust plays itself*. Add a handler that does and cost accounting silently diverges.

- **`src/server/codes.ts` — `normaliseCode` rejects ambiguous glyphs instead of
  remapping them.** An earlier version folded `O→Q` and `1→J` and could join a player
  to the **wrong room**. Never add fuzzy matching. Guarded by `store.test.ts`.

- **`src/server/store-supabase.ts` — the replay check runs *before* `planMove`.**
  This was wrong once: with the check after the engine, a retried move came back as
  "you already drew this turn" and wedged the client. The memory store orders it the
  other way; do **not** harmonise them by moving the Supabase check later.

- **`src/components/useCardDrag.ts` — `if (gesture.current) setDrag(null)`,
  unconditional.** This is the fix for a drag that stayed permanently stuck after a
  lost `pointercancel`. Do not make it conditional. Also: every piece of gesture state
  is a `useRef` on purpose — the hook re-subscribes its window listeners on every
  render and only survives that because no gesture state lives in React state.
  Converting any of them to `useState` breaks dragging in a way that looks random.
  And the `touch-action: pan-x` inline style is what actually prevents scrolling; the
  neighbouring `preventDefault` does not.

- **`src/lib/feed.ts` — chat bubble age is measured from when *this client* first saw
  a message, not from the server timestamp.** Two different clocks; a phone a few
  minutes out would otherwise show everything forever or nothing at all. An earlier
  version armed one timeout per batch, which React cancelled on the next poll's
  re-render, leaving bubbles up permanently.

- **`engine.ts` logs "drew N cards", not *which* cards.** That restraint is security:
  the log is the only free-text channel in a `PlayerView`, it renders card **names**,
  and the id-substring leak test cannot see names. A log line naming a card still in
  someone's hand would leak and pass every test.

---

## 7. Live bugs

Ranked. The first is player-visible in an ordinary game.

### 7.1 Payment sheet softlock — fix this first

`src/components/PendingPanel.tsx:158`:

```ts
const debt    = pending.debts.find((d) => !d.settled && d.debtor === meId)
const counter = pending.debts.find(
  (d) => !d.settled && d.creditor === meId && d.jsnChain.length % 2 === 1,
)
```

`debt` is missing the parity check that `counter` has one line below. After the
debtor plays Just Say No (chain length 1, debt unsettled), the **debtor** is still
shown the full "You owe X" sheet, with live `Pay` and `Just Say No instead` buttons.
Both are rejected by the engine, and the sheet renders without `onClose` on purpose,
so it cannot be dismissed — two buttons that only produce error toasts.

`GameTable.tsx:277` has the same omission — `d.debtor === me.id` with no parity
check, sitting right beside a creditor branch that does check it. The correct rule
already exists in
`src/store/game.ts` (`nextActor`): the debtor acts only when `jsnChain.length` is
even. Mirror it.

### 7.2 The same Double The Rent card can be played twice

*Reproduced 2026-11-12.* `doubleWith: ['act-doubleRent-0', 'act-doubleRent-0']` is
accepted. Each entry is validated independently against `player.hand.includes(d)`,
which is true both times. Then `amount *= 2 ** doubles.length` charges **×4**, and:

```ts
for (const d of doubles) { removeFromHand(player, d); state.discardPile.push(d) }
```

`removeFromHand` returns a boolean that is ignored, and `push` runs unconditionally —
so the same card id ends up in the discard pile **twice**. Card conservation is broken
for the rest of the game. `src/server/schema.ts` does not save you:
`doubleWith: z.array(cardId).max(2)` has no uniqueness check.

In my probe the card appeared twice in play and total slots exceeded unique ids by
exactly one.

### 7.3 `checkWin` awards by seating order, not by actor

*Reproduced 2026-11-12.*

```ts
for (const p of state.players) {
  if (completedSetCount(p) >= SETS_TO_WIN) { state.winner = p.id; return }
}
```

With both players on 3 sets and **p2 as the actor**, the winner came back as **p1** —
the player seated first, who did nothing. A Forced Deal that completes a set for both
sides hands the win to whoever joined the room first.

Worse: `checkWin` also runs inside the payment path, so a player can win **during
someone else's turn** with no move of their own, because paid-over property lands
straight on the creditor's board.

### 7.4 Deal Breaker merge destroys buildings

`existing.house = existing.house ?? stack.house` (same for `hotel`). When the thief
already holds that group *and* already has a card in that slot, the victim's House or
Hotel is dropped — gone from every hand, bank, board and pile. Two cards leave the
game permanently.

### 7.5 The fuzz test that sounds like it covers all of this does not

`engine.test.ts` "conservation across a long random game" is `draw → (maybe discard)
→ endTurn`, sixty times. Its if/else chain only ever names `draw`, `discard`,
`justSayNo` and `pay`, and has no branch for any play — so no card is ever played, no
debt ever opens, and the `pay` branch is dead too. **Not** an ordering problem; fix
the test, not the move ordering.

### 7.6 Smaller, but real

- **No timeout path exists.** `PendingState.deadline` is `null` at all three
  construction sites and nothing compares it to a clock. A debtor who closes the tab
  **freezes the table permanently** — the only code that clears `pending` is the turn
  advance, which the pending itself blocks.
- **`forfeited` is read in 11 places and never set `true`** (only the `false`
  initialiser). Every "player left" branch is dead code that looks correct.
- **`PendingState.id` is documented as a stale-response guard but the engine never
  reads it.** Staleness is handled by `version` CAS in the store layer.
- **`clientMoveId` is in the engine's signature and ignored by it.** Dedupe lives
  entirely in the store layer; a new caller must go through the store or implement it.
- **The engine lets you bank a property or rent card as money.** Only the multi-wild
  is refused, and only as a side effect of having bank value 0. A divergence from real
  Monopoly Deal that only the UI currently prevents.
- **`view.ts` passes `effect: pending.effect` by reference** instead of rebuilding it
  — the one hole in the whitelist. And `redactPending` is covered by **zero** leak
  tests, because `view.test.ts`'s helper never opens a debt.
- **`ThrowOverlay`'s cleanup timer is cancelled** because `onHit` is an inline arrow
  in `GameTable.tsx` whose `setHitSeat` re-renders the parent and changes the effect's
  dep. Fix by stabilising `onHit` with `useCallback`. Until then, reduced-motion users
  accumulate permanent emoji stickers, because `globals.css` disables `.lob` and with
  it the fade-out.

---

## 8. Which documents to trust

| Document | Verdict |
|---|---|
| `docs/DEPLOYING.md` | **Mostly accurate and worth keeping** — except three things, below. |
| `docs/ARCHITECTURE.draft.md` | **Describes a different game.** Labelled "implementation-ready"; it specifies phases `'play'/'scoring'/'over'` (code: `'playing'/'finished'`), card ids like `"H7"` (code: `prop-brown-0`), plus `turnDeadline`, `pendingDraw`, `direction`, `scores` and a `pass` move — none of which exist. It recommends Supabase Realtime Broadcast and `GAME_STORE`/`GAME_TRANSPORT` env flags; none were built. Read it as history. |
| `docs/RETHEME-PLAN.md` | **Describes reverted work** — an Indonesian "koruptor" re-theme that was undone. Its trademark checklist is still a live, unaddressed concern (§10). |
| `README.md` | **Untouched create-next-app boilerplate.** Replace it. |

### `DEPLOYING.md` defects

1. **Step 2 tells you to run only `0001_init.sql` and never mentions
   `0002_chat.sql`.** Follow it literally on a fresh project and **nothing works from
   the first request** — room creation inserts `messages: []` (missing column → 503),
   and every write sends all 8 args to `commit_room`, which has no 8-arg candidate.
   The troubleshooting entry then tells you to fix it by re-running "the whole SQL
   file", i.e. 0001 again, which does not help.
2. **It says the Supabase group is "19 tests". It is 28.**
3. **"The app warns if only one is set" is half false.** URL set without key → loud
   error. **Key set without URL → silent fallback**, no warning.

---

## 9. Environment and deployment

Every variable the code reads (found by grepping `src/`; `.env.local` was not opened):

| Variable | Required | Unset behaviour |
|---|---|---|
| `GAME_SECRET` | **production: yes, ≥16 chars** | Dev gets a hardcoded fallback. In production it **throws**. A secret shorter than 16 chars fails identically to a missing one. **Rotating it invalidates every identity cookie and drops every player's seat mid-game.** |
| `SUPABASE_URL` | for cross-device multiplayer | falls back to `NEXT_PUBLIC_SUPABASE_URL`; if neither, memory store |
| `SUPABASE_SERVICE_ROLE_KEY` | for cross-device multiplayer | memory store. **Full-access credential, bypasses RLS — server-only, never `NEXT_PUBLIC_`.** |
| `NEXT_PUBLIC_SUPABASE_URL` | no | undocumented fallback for the URL |
| `ALLOW_MEMORY_STORE` | no | silences the production memory-store error |
| `NODE_ENV` | set by tooling | also gates the `secure` cookie flag and the dev-only `window.__game` debug hook |

**A fresh clone with no env works.** `npm install && npm run dev` gives a fully
functional app: memory store, dev identity fallback, pass-and-play / bots / tutorial
all local. Online rooms even work, on one machine, for as long as the process lives.
What breaks is production: no `GAME_SECRET` → create/join throw 500; no Supabase →
memory store on serverless, where each lambda has its own heap and rooms vanish at
random (the code prints a loud `FATAL-ish` error for exactly this).

**Migrations.** No tooling — paste the SQL into the Supabase dashboard SQL editor, in
order: `0001_init.sql` then `0002_chat.sql`. Both are fully idempotent (no INSERTs,
no DROPs, everything `if not exists` / `create or replace`). **Both have already been
run against the live project by the owner.** There are no down-migrations.

> **Overload trap:** `create or replace function` only replaces a *matching
> signature*. 0001 declares `commit_room` with 7 params, 0002 with 8. A correctly
> migrated database holds **both**. A future `0003` that edits the body copied from
> 0001 edits the **dead** 7-arg function and appears to do nothing. The app is
> unaffected — it always sends all eight named args.

**Security posture.** RLS is enabled on both tables with **zero policies**,
deliberately: browsers never touch the database, all access is service-role from route
handlers (which bypasses RLS), so even a leaked anon key can read nothing.

**Deploying.** `npx vercel --prod --yes`. Note: the Vercel CLI login on the owner's
machine **has expired** — run `vercel login` first. There is no CI, no `.github/`, no
`vercel.json`. After deploying, hand out the **alias**, not the fresh deployment URL.

**Runtime.** No route declares `export const runtime`. Everything is Node by default,
and every server module reaches for `node:crypto` (`randomInt`, `timingSafeEqual`,
`randomUUID`). Adding an edge runtime anywhere breaks identity, room codes and
shuffling at once. Likewise, do not add `import 'server-only'` to `src/server/codes.ts`
— the client lobby page imports `normaliseCode` from it.

---

## 10. Decisions already made — please don't relitigate

- **No real Monopoly/Hasbro assets.** The owner asked for them to be crawled; it was
  declined on trademark grounds (the app is publicly deployed) and the art direction
  went original instead. Property sets were renamed (Dockside, Riverside, Old Town…).
  **However:** `src/game/cardText.ts` still reproduces Hasbro's card names verbatim
  (`Pass Go`, `Sly Deal`, `Forced Deal`, `Deal Breaker`, `Double The Rent`,
  `Just Say No!`, `It's My Birthday`, `Debt Collector`), while `src/game/theme.ts`
  claims in a doc comment that "everything player-visible is original" — which is not
  true today. Those names also appear in user-visible log text and in a test
  assertion, so renaming them is not a string swap. `RETHEME-PLAN.md` already flags
  this as outstanding Phase 0 work.
- **Portrait, plain cloth.** A landscape "poker table" layout was built and reverted.
  Residue: `ActionSheet.tsx:190` and `CardDetail.tsx:34` still justify their two-column
  layout with "the game is played in landscape". The layout is fine; the rationale is
  stale.
- **English, not the "koruptor" re-theme.** Built, then reverted. Residue:
  `src/game/view.ts:49` and `:52` carry two orphaned Indonesian doc comments
  ("Arketipe dan target…", "Berapa set dari menunya…") stacked above a field they do
  not describe, and one Bahasa log line survives in `engine.ts` among English ones,
  printed whenever anyone plays a House or Hotel.
- **Hand-written CSS keyframes, not a motion library.** `motion`, `clsx`,
  `tailwind-merge` and `nanoid` are all declared in `package.json` and **never
  imported**. The house style is keyframes in `globals.css` and template literals for
  classes. Don't reach for `cn()` or `<motion.div>` on sight — and note that
  `globals.css` is the single source of truth for `prefers-reduced-motion`.

---

## 11. Blocked on the owner

Two items cannot progress without input. Don't burn a session rediscovering them.

1. **The font.** It was supplied only as a screenshot of a character map, which cannot
   be installed. A `.ttf`/`.otf` file or the font's name is needed. (The screenshot
   does not look like Monopoly's actual typeface, Kabel.)
2. **iPad Safari.** A failure was reported but never reproduced, because the exact
   symptom (blank? broken layout? untappable?) and the iPadOS version were never
   supplied. Working hypothesis: Tailwind v4 requires Safari 16.4+.

---

## 12. File map

**Rules — change these and you change the game**
- `src/game/engine.ts` (856) — the entire reducer. The only place rules live.
- `src/game/moves.ts` (170) — the complete input alphabet: 16 move types, plus
  `PLAY_CONSUMING` (which moves cost one of the three plays).
- `src/game/types.ts` (252) — state shapes and the four design constraints that
  explain why the code looks the way it does.
- `src/game/deck.ts` (212) — group table, rent ladder, every game constant.
- `src/game/state.ts` (149) — `createGame` and the pure read helpers. Change
  `isSetComplete` and you change the win condition.
- `src/game/rng.ts` (90) — mulberry32; the basis of the verifiable-shuffle claim.

**Derived views**
- `src/game/view.ts` (241) — **security-critical.** The only `GameState` → client path.
- `src/game/bot.ts` (390) — decides from a redacted `PlayerView`, never `GameState`.
  Fairness by construction. Contains the only `Math.random()` in `src/game`.
- `src/game/tutorial.ts` (126) — stacked opening hand; steps advance on engine facts.
- `src/game/hints.ts`, `theme.ts`, `cardText.ts` — legal-move hints, set naming +
  WCAG contrast helpers, action card wording.

**Server**
- `src/server/room.ts` (287) — shared validation (`planJoin`/`planStart`/`planMove`/
  `planMessage`) so the two backends cannot drift. Room TTL 6h, away-after 20s.
- `src/server/store-supabase.ts` (364) / `store-memory.ts` (235) — the two backends.
- `src/server/store.ts` (92) — backend selection and `SUPABASE_URL` normalisation.
- `src/server/store.contract.ts` (396) — the behavioural contract both must satisfy.
- `src/server/identity.ts` (58) — HMAC-signed HttpOnly cookie.
- `src/server/schema.ts` (70) — the zod edge.
- `src/app/api/rooms/**` — seven routes, all thin.

**Client**
- `src/components/GameTable.tsx` (1027) — the table. Biggest file in the repo.
- `src/components/CardFace.tsx` (568) — card rendering.
- `src/components/useCardDrag.ts` (220) — pointer-events drag. Read §6 first.
- `src/components/TableTalk.tsx` (450) — chat feed, send bar, thrown emoji.
- `src/store/online.ts` (243) — the doorbell poll. `src/store/game.ts` (224) — local play.
- `src/app/globals.css` (342) — Tailwind v4 `@theme` tokens + every animation.

**Database**
- `supabase/migrations/0001_init.sql` (206), `0002_chat.sql` (85).

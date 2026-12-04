# Deal Cards

A realtime multiplayer property-set card game. Collect complete sets of properties, charge rent, and use action cards to get ahead. Play against bots or invite friends into an online room.

Built with Next.js, React, TypeScript, Zustand and Supabase, and designed to run on Vercel.

## Features

- **Online rooms**: create a room, share the code, and play turn by turn with up to several players.
- **Bot opponents**: play solo against bots that follow the same rules as everyone else.
- **Table talk**: a short chat at the table.
- **Interactive tutorial**: the "How to play" screen reads its numbers from the game constants, so it cannot drift from the rules the engine enforces.
- **Hidden information stays hidden**: the server sends each player only their own view of the game.

## How realtime works

The realtime channel is a doorbell, not a mail carrier. It carries only a tiny `{ kind, version, seq }` hint and never any game data. When a client hears it, it fetches its own authenticated view of the game. This keeps hidden cards safe by construction, works on serverless hosting with no WebSocket server, and means the transport can be swapped for plain polling.

The server is authoritative. Every move is a stateless request handler that reads the room, computes the next state with the game engine, and commits it in one database transaction. Row level security is enabled with no policies, so the database is reachable only through the server.

See [docs/ARCHITECTURE.draft.md](docs/ARCHITECTURE.draft.md) for the full design.

## Project layout

```
src/game/        rules engine, deck, bot, hints, tutorial (pure TypeScript, unit tested)
src/server/      room store, identity, move handling
src/app/api/     room endpoints: join, start, move, say, version
src/components/  table, cards, sheets, tutorial UI
src/store/       client state (Zustand)
supabase/        SQL migrations
docs/            architecture, deployment, handover notes
```

## Running locally

```bash
npm install
npm run dev
```

With no environment variables set, the game runs with an in-memory store, which is enough for solo play against bots in development.

For online play, create a Supabase project, run the SQL in `supabase/migrations/`, and set these in `.env.local`:

```
GAME_SECRET=<at least 16 random characters>
SUPABASE_URL=<your project API URL>
SUPABASE_SERVICE_ROLE_KEY=<your service_role key, server only>
```

Never expose the service role key to the browser. Deployment steps are in [docs/DEPLOYING.md](docs/DEPLOYING.md).

## Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm run test       # unit tests (Vitest)
npm run typecheck  # TypeScript check
npm run lint       # ESLint
```

## Disclaimer

An independent fan project for learning purposes. It is not affiliated with or endorsed by any game publisher or trademark owner.

-- Deal Cards: rooms, moves, and the transactional commit functions.
--
-- Run this once in the Supabase SQL editor (or via `supabase db push`).
--
-- DESIGN NOTE
-- The rules engine is TypeScript, so Postgres cannot evaluate a move. Instead
-- the application does:
--
--   1. read (version N, state)
--   2. run the pure engine in Node -> new state
--   3. call commit_room(...) which takes the ROW LOCK, verifies the version is
--      still N, and only then writes
--
-- Racing writers block on the lock, wake to find N+1, are told 'stale', and
-- retry against fresh state. That gives serialisable behaviour without moving
-- game rules into SQL.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.rooms (
  code         text primary key,
  host_id      text        not null,
  -- [{ id, name, lastSeen }]
  seats        jsonb       not null default '[]'::jsonb,
  -- Null until the host deals. The full authoritative GameState.
  state        jsonb,
  -- Kept server-side only; revealed to clients once the game is finished.
  seed         text,
  seed_commit  text,
  -- Bumped on every change a client should react to. Presence does NOT bump it.
  version      integer     not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists rooms_updated_at_idx on public.rooms (updated_at);

-- One row per applied move intent. The primary key IS the idempotency
-- guarantee: a retried submission cannot insert twice.
create table if not exists public.room_moves (
  code           text    not null references public.rooms(code) on delete cascade,
  client_move_id text    not null,
  version        integer not null,
  created_at     timestamptz not null default now(),
  primary key (code, client_move_id)
);

-- ---------------------------------------------------------------------------
-- Row level security: ENABLED WITH NO POLICIES, deliberately.
--
-- Browsers never query these tables. Every read and write goes through our own
-- route handlers using the service role, which bypasses RLS. With RLS on and no
-- policies, the anon and authenticated keys can read nothing — so even a leaked
-- anon key cannot dump anyone's hand or the deck order.
-- ---------------------------------------------------------------------------

alter table public.rooms       enable row level security;
alter table public.room_moves  enable row level security;

-- ---------------------------------------------------------------------------
-- commit_room: the single write path
-- ---------------------------------------------------------------------------
--
-- Optimistic concurrency with a real lock. Pass only the columns you intend to
-- change; NULL means "leave alone" (use p_clear_state to null out state).
--
-- p_client_move_id, when given, makes the call idempotent.
--
-- Returns exactly one row: status is 'ok' | 'stale' | 'duplicate' | 'missing'.
create or replace function public.commit_room(
  p_code             text,
  p_expected_version integer,
  p_seats            jsonb   default null,
  p_state            jsonb   default null,
  p_seed             text    default null,
  p_seed_commit      text    default null,
  p_client_move_id   text    default null
)
returns table (status text, version integer, room jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_version integer;
  v_dup     integer;
begin
  -- FOR UPDATE serialises every concurrent writer for this room.
  select r.version into v_version
  from public.rooms r
  where r.code = p_code
  for update;

  if not found then
    return query select 'missing'::text, null::integer, null::jsonb;
    return;
  end if;

  if p_client_move_id is not null then
    select m.version into v_dup
    from public.room_moves m
    where m.code = p_code and m.client_move_id = p_client_move_id;

    if v_dup is not null then
      -- Already applied. Hand back the current room untouched.
      return query
        select 'duplicate'::text, r.version, to_jsonb(r)
        from public.rooms r where r.code = p_code;
      return;
    end if;
  end if;

  if v_version <> p_expected_version then
    return query
      select 'stale'::text, r.version, to_jsonb(r)
      from public.rooms r where r.code = p_code;
    return;
  end if;

  update public.rooms r
  set seats       = coalesce(p_seats, r.seats),
      state       = coalesce(p_state, r.state),
      seed        = coalesce(p_seed, r.seed),
      seed_commit = coalesce(p_seed_commit, r.seed_commit),
      version     = r.version + 1,
      updated_at  = now()
  where r.code = p_code;

  if p_client_move_id is not null then
    insert into public.room_moves (code, client_move_id, version)
    values (p_code, p_client_move_id, v_version + 1);
  end if;

  return query
    select 'ok'::text, r.version, to_jsonb(r)
    from public.rooms r where r.code = p_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- touch_seat: presence WITHOUT bumping the version
-- ---------------------------------------------------------------------------
--
-- Every player polls constantly. If refreshing "last seen" bumped `version`,
-- each poll would look like a change and trigger a full snapshot fetch from
-- every other player — a self-sustaining refetch storm. So presence writes
-- `seats` and `updated_at` only, and never `version`.
create or replace function public.touch_seat(
  p_code      text,
  p_player_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rooms r
  set seats = (
        select coalesce(jsonb_agg(
                 case
                   when s->>'id' = p_player_id
                     then jsonb_set(s, '{lastSeen}',
                            to_jsonb((extract(epoch from now()) * 1000)::bigint))
                   else s
                 end
               ), '[]'::jsonb)
        from jsonb_array_elements(r.seats) s
      ),
      updated_at = now()
  where r.code = p_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- reap_rooms: lazy expiry
-- ---------------------------------------------------------------------------
--
-- Called opportunistically by the app rather than on a schedule, because
-- Vercel's Hobby cron only fires once a day with up to an hour of jitter.
create or replace function public.reap_rooms(p_ttl_seconds integer default 21600)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  with gone as (
    delete from public.rooms
    where updated_at < now() - make_interval(secs => p_ttl_seconds)
    returning 1
  )
  select count(*) into n from gone;
  return n;
end;
$$;

-- Route handlers use the service role, which bypasses RLS. Make sure the
-- anon/authenticated roles cannot call the functions directly either.
revoke all on function public.commit_room(text, integer, jsonb, jsonb, text, text, text) from public;
revoke all on function public.touch_seat(text, text) from public;
revoke all on function public.reap_rooms(integer) from public;

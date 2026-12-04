-- Table talk: chat, reactions, and thrown emoji.
--
-- Run this AFTER 0001_init.sql, in the Supabase SQL editor.
--
-- Messages are kept on the room row rather than in their own table because a
-- room only keeps its last 40 and they are always read together with the room.
-- They carry no game effect: the rules engine never reads this column.

alter table public.rooms
  add column if not exists messages jsonb not null default '[]'::jsonb;

-- commit_room gains a messages parameter. Same optimistic-concurrency contract
-- as before: NULL means "leave this column alone".
create or replace function public.commit_room(
  p_code             text,
  p_expected_version integer,
  p_seats            jsonb   default null,
  p_state            jsonb   default null,
  p_seed             text    default null,
  p_seed_commit      text    default null,
  p_client_move_id   text    default null,
  p_messages         jsonb   default null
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
      messages    = coalesce(p_messages, r.messages),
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

revoke all on function public.commit_room(text, integer, jsonb, jsonb, text, text, text, jsonb) from public;

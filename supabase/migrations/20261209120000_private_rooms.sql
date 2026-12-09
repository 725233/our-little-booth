-- =====================================================================
-- Our Little Booth — private two-person rooms (Phase 2)
--
-- * Rooms and memberships can only be created/changed through the
--   SECURITY DEFINER functions below; there are no INSERT/UPDATE/DELETE
--   policies, so direct writes from the browser are impossible.
-- * Invite tokens are random 192-bit values. Only their SHA-256 hash is
--   stored; the plaintext exists only in the invitation link.
-- * Members can read only rooms they belong to (RLS).
-- * Realtime private channels named `room:<uuid>` are restricted to the
--   two members of that room (RLS on realtime.messages).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables

create table if not exists public.rooms (
  id                uuid primary key default gen_random_uuid(),
  created_by        uuid not null references auth.users (id) on delete cascade,
  invite_token_hash text not null unique,
  invite_expires_at timestamptz not null,
  expires_at        timestamptz not null,
  created_at        timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id   uuid not null references public.rooms (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  slot      text not null check (slot in ('left', 'right')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, slot)
);

create index if not exists room_members_user_id_idx on public.room_members (user_id);
create index if not exists rooms_created_by_created_at_idx on public.rooms (created_by, created_at);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;

-- Nobody but the functions below writes; members may read a safe subset.
revoke all on public.rooms from anon, authenticated;
revoke all on public.room_members from anon, authenticated;
grant select (id, created_by, invite_expires_at, expires_at, created_at) on public.rooms to authenticated;
grant select (room_id, user_id, slot, joined_at) on public.room_members to authenticated;

-- --------------------------------------------------------------- helpers

create or replace function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.room_members m
    join public.rooms r on r.id = m.room_id
    where m.room_id = p_room_id
      and m.user_id = (select auth.uid())
      and r.expires_at > now()
  );
$$;

-- Realtime topic guard: only `room:<uuid>` topics of rooms you belong to.
create or replace function public.can_access_room_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_topic is null or p_topic !~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_room_member(substring(p_topic from 6)::uuid);
end;
$$;

-- ---------------------------------------------------------------- policies

drop policy if exists "Members can read their rooms" on public.rooms;
create policy "Members can read their rooms"
  on public.rooms for select
  to authenticated
  using (public.is_room_member(id));

drop policy if exists "Members can read their room's membership" on public.room_members;
create policy "Members can read their room's membership"
  on public.room_members for select
  to authenticated
  using (public.is_room_member(room_id));

-- --------------------------------------------------------------- functions

create or replace function public.create_room()
returns table (room_id uuid, invite_token text, invite_expires_at timestamptz, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid    uuid := auth.uid();
  v_token  text;
  v_room   uuid;
  v_recent integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Light abuse protection: at most 10 new rooms per user per hour.
  select count(*) into v_recent
  from public.rooms r
  where r.created_by = v_uid and r.created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  -- 24 random bytes → 32-char base64url token.
  v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');

  insert into public.rooms (created_by, invite_token_hash, invite_expires_at, expires_at)
  values (
    v_uid,
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    now() + interval '24 hours',
    now() + interval '24 hours'
  )
  returning id into v_room;

  insert into public.room_members (room_id, user_id, slot) values (v_room, v_uid, 'left');

  return query
    select r.id, v_token, r.invite_expires_at, r.expires_at
    from public.rooms r
    where r.id = v_room;
end;
$$;

-- Join with an invite token, or re-enter a room you already belong to
-- (pass p_token = null). Invalid ids and invalid tokens fail identically.
create or replace function public.join_room(p_room_id uuid, p_token text default null)
returns table (room_id uuid, slot text, expires_at timestamptz, created_by uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid   uuid := auth.uid();
  v_room  public.rooms%rowtype;
  v_slot  text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Lock the room row so two simultaneous joins can't both take a slot.
  select * into v_room from public.rooms r where r.id = p_room_id for update;
  if not found then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  select m.slot into v_slot
  from public.room_members m
  where m.room_id = p_room_id and m.user_id = v_uid;

  if v_slot is not null then
    if v_room.expires_at <= now() then
      raise exception 'room_expired' using errcode = 'P0001';
    end if;
    return query select v_room.id, v_slot, v_room.expires_at, v_room.created_by;
    return;
  end if;

  if p_token is null
     or v_room.invite_token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex') then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  if v_room.invite_expires_at <= now() or v_room.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.room_members m where m.room_id = p_room_id;
  if v_count >= 2 then
    raise exception 'room_full' using errcode = 'P0001';
  end if;

  select case when exists (
           select 1 from public.room_members m where m.room_id = p_room_id and m.slot = 'left'
         ) then 'right' else 'left' end
  into v_slot;

  insert into public.room_members (room_id, user_id, slot) values (p_room_id, v_uid, v_slot);

  return query select v_room.id, v_slot, v_room.expires_at, v_room.created_by;
end;
$$;

-- The creator can issue a fresh link (the old one stops working).
create or replace function public.rotate_invite(p_room_id uuid)
returns table (invite_token text, invite_expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid   uuid := auth.uid();
  v_token text;
  v_exp   timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');

  update public.rooms r
     set invite_token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
         invite_expires_at = least(now() + interval '24 hours', r.expires_at)
   where r.id = p_room_id
     and r.created_by = v_uid
     and r.expires_at > now()
  returning r.invite_expires_at into v_exp;

  if not found then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  return query select v_token, v_exp;
end;
$$;

-- Leave a room. If the creator leaves, the whole room is deleted.
create or replace function public.leave_room(p_room_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  delete from public.rooms r where r.id = p_room_id and r.created_by = v_uid;
  if not found then
    delete from public.room_members m where m.room_id = p_room_id and m.user_id = v_uid;
  end if;
end;
$$;

revoke all on function public.is_room_member(uuid) from public, anon;
revoke all on function public.can_access_room_topic(text) from public, anon;
revoke all on function public.create_room() from public, anon;
revoke all on function public.join_room(uuid, text) from public, anon;
revoke all on function public.rotate_invite(uuid) from public, anon;
revoke all on function public.leave_room(uuid) from public, anon;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.can_access_room_topic(text) to authenticated;
grant execute on function public.create_room() to authenticated;
grant execute on function public.join_room(uuid, text) to authenticated;
grant execute on function public.rotate_invite(uuid) to authenticated;
grant execute on function public.leave_room(uuid) to authenticated;

-- ------------------------------------------------- realtime authorization
-- Private channels only: broadcast (signalling, sync) and presence.

drop policy if exists "Room members can receive room messages" on realtime.messages;
create policy "Room members can receive room messages"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.can_access_room_topic((select realtime.topic()))
  );

drop policy if exists "Room members can send room messages" on realtime.messages;
create policy "Room members can send room messages"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.can_access_room_topic((select realtime.topic()))
  );

-- =====================================================================
-- Our Little Booth — guest seat recovery (fixes "Booth Full" for the
-- invited partner)
--
-- Problem: the second seat went to the FIRST anonymous identity that loaded
-- the invitation link and was never released. A link opened in a messaging
-- app's in-app browser, on another device, by a link scanner, or by a lost /
-- duplicated anonymous session took the seat forever, so the real partner
-- got `room_full`.
--
-- Fix (the two-person limit stays strict):
--  * Members send a heartbeat (`touch_room`) while they are in the booth.
--  * The creator always holds the 'left' seat and can never be displaced.
--  * The guest seat ('right') can be reclaimed ONLY by someone holding the
--    current invitation token, and ONLY when the current guest has been
--    silent for 30 seconds (i.e. the seat is abandoned). An active guest is
--    never displaced.
--  * The creator can free the guest seat explicitly (`release_guest_seat`).
-- All existing RLS policies and grants are unchanged.
-- =====================================================================

alter table public.room_members
  add column if not exists last_seen_at timestamptz not null default now();

grant select (last_seen_at) on public.room_members to authenticated;

-- ------------------------------------------------------------------ join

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
  v_guest public.room_members%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Lock the room row so simultaneous joins are serialised.
  select * into v_room from public.rooms r where r.id = p_room_id for update;
  if not found then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  -- Existing member (refresh / reconnect): keep the same seat.
  select m.slot into v_slot
  from public.room_members m
  where m.room_id = p_room_id and m.user_id = v_uid;

  if v_slot is not null then
    if v_room.expires_at <= now() then
      raise exception 'room_expired' using errcode = 'P0001';
    end if;
    update public.room_members m set last_seen_at = now()
     where m.room_id = p_room_id and m.user_id = v_uid;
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

  -- The guest seat. The creator's seat ('left') is never offered or taken.
  select * into v_guest
  from public.room_members m
  where m.room_id = p_room_id and m.user_id <> v_room.created_by
  limit 1;

  if found then
    if v_guest.last_seen_at > now() - interval '30 seconds' then
      raise exception 'room_full' using errcode = 'P0001';
    end if;
    -- Abandoned seat (no heartbeat for 30s): hand it to the invite holder.
    delete from public.room_members m
     where m.room_id = p_room_id and m.user_id = v_guest.user_id;
  end if;

  v_slot := case
    when exists (select 1 from public.room_members m where m.room_id = p_room_id and m.slot = 'left')
      then 'right'
    else 'left'
  end;

  insert into public.room_members (room_id, user_id, slot, last_seen_at)
  values (p_room_id, v_uid, v_slot, now());

  return query select v_room.id, v_slot, v_room.expires_at, v_room.created_by;
end;
$$;

-- ------------------------------------------------------------- heartbeat

-- Returns false when the caller is no longer a member (seat was released).
create or replace function public.touch_room(p_room_id uuid)
returns boolean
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
  update public.room_members m
     set last_seen_at = now()
    from public.rooms r
   where m.room_id = p_room_id
     and m.user_id = v_uid
     and r.id = m.room_id
     and r.expires_at > now();
  return found;
end;
$$;

-- ------------------------------------------------- creator frees the seat

create or replace function public.release_guest_seat(p_room_id uuid)
returns boolean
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
  if not exists (select 1 from public.rooms r where r.id = p_room_id and r.created_by = v_uid) then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;
  delete from public.room_members m
   where m.room_id = p_room_id and m.user_id <> v_uid;
  return found;
end;
$$;

revoke all on function public.join_room(uuid, text) from public, anon;
revoke all on function public.touch_room(uuid) from public, anon;
revoke all on function public.release_guest_seat(uuid) from public, anon;
grant execute on function public.join_room(uuid, text) to authenticated;
grant execute on function public.touch_room(uuid) to authenticated;
grant execute on function public.release_guest_seat(uuid) to authenticated;

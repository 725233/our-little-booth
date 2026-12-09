-- =====================================================================
-- Our Little Booth — make guest-seat recovery atomic and throttle-safe
--
-- 1. Atomicity. join_room read the guest's last_seen_at WITHOUT locking the
--    guest's row, then deleted it. A heartbeat (touch_room) committing in
--    between could still be displaced. The guest row is now read
--    `FOR UPDATE` (so a concurrent heartbeat is waited for and its new
--    last_seen_at is seen), and the delete re-checks staleness.
--
-- 2. Background throttling. Browsers throttle timers in hidden tabs (Chrome:
--    about once per minute after a few minutes), so a guest who is still on a
--    call in a background tab can go ~60s between heartbeats. The abandoned-
--    seat window is raised from 30s to 90s.
--
-- Unchanged: RLS policies, grants, the strict two-person limit, the creator's
-- seat is never taken, and only the current invitation holder can reclaim an
-- abandoned guest seat.
-- =====================================================================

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
  v_grace constant interval := interval '90 seconds';
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Serialise joins for this room.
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

  -- Lock the guest's row: a heartbeat in flight is waited for, and we see
  -- its fresh last_seen_at. The creator's row is never considered.
  select * into v_guest
  from public.room_members m
  where m.room_id = p_room_id and m.user_id <> v_room.created_by
  limit 1
  for update;

  if found then
    if v_guest.last_seen_at > clock_timestamp() - v_grace then
      raise exception 'room_full' using errcode = 'P0001';
    end if;
    -- Abandoned seat: hand it to the invitation holder (re-checked atomically).
    delete from public.room_members m
     where m.room_id = p_room_id
       and m.user_id = v_guest.user_id
       and m.last_seen_at <= clock_timestamp() - v_grace;
    if not found then
      raise exception 'room_full' using errcode = 'P0001';
    end if;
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

-- Heartbeat uses the wall clock so long transactions can't age a seat.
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
     set last_seen_at = clock_timestamp()
    from public.rooms r
   where m.room_id = p_room_id
     and m.user_id = v_uid
     and r.id = m.room_id
     and r.expires_at > now();
  return found;
end;
$$;

revoke all on function public.join_room(uuid, text) from public, anon;
revoke all on function public.touch_room(uuid) from public, anon;
grant execute on function public.join_room(uuid, text) to authenticated;
grant execute on function public.touch_room(uuid) to authenticated;

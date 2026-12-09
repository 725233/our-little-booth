import { getSupabase } from "@/lib/supabase/client";
import type { Slot } from "./room-state";

export type RoomErrorCode =
  | "invite_invalid"
  | "invite_expired"
  | "room_expired"
  | "room_full"
  | "rate_limited"
  | "not_authenticated"
  | "anonymous_disabled"
  | "not_configured"
  | "network"
  | "unknown";

export class RoomError extends Error {
  constructor(readonly code: RoomErrorCode) {
    super(code);
  }
}

const KNOWN: RoomErrorCode[] = [
  "invite_invalid",
  "invite_expired",
  "room_expired",
  "room_full",
  "rate_limited",
  "not_authenticated",
  "anonymous_disabled",
];

export function toRoomError(error: unknown): RoomError {
  if (error instanceof RoomError) return error;
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  const code = KNOWN.find((k) => message.includes(k));
  if (code) return new RoomError(code);
  if (/fetch|network|Failed to fetch/i.test(message)) return new RoomError("network");
  return new RoomError("unknown");
}

export const ROOM_ERROR_COPY: Record<RoomErrorCode, { title: string; body: string }> = {
  invite_invalid: {
    title: "This booth is private",
    body: "The invitation link is invalid or has been replaced. Ask your person to send you a fresh link.",
  },
  invite_expired: {
    title: "This invitation has expired",
    body: "Invitations last 24 hours. Ask your person to send a new link.",
  },
  room_expired: {
    title: "This booth has closed",
    body: "Booths stay open for 24 hours. You can open a new one any time.",
  },
  room_full: {
    title: "This booth is already full",
    body: "Someone is in the second seat right now. If that was you on another device or app, close it there and try again in a minute or two — or ask your person to free the seat from their booth.",
  },
  rate_limited: {
    title: "Too many booths at once",
    body: "Please wait a little while before opening another booth.",
  },
  not_authenticated: {
    title: "We couldn't sign you in",
    body: "Please refresh the page and try again.",
  },
  anonymous_disabled: {
    title: "Guest sign-in is turned off",
    body: "Anonymous sign-ins need to be enabled in the Supabase dashboard (Authentication → Sign In / Providers).",
  },
  not_configured: {
    title: "Rooms aren't set up yet",
    body: "Supabase environment variables are missing. The solo booth still works.",
  },
  network: {
    title: "You seem to be offline",
    body: "Check your connection and try again.",
  },
  unknown: {
    title: "Something went wrong",
    body: "Please try again in a moment.",
  },
};

export interface CreatedRoom {
  roomId: string;
  inviteToken: string;
  inviteExpiresAt: string;
  expiresAt: string;
}

export interface Membership {
  roomId: string;
  slot: Slot;
  expiresAt: string;
  isCreator: boolean;
}

export async function createRoom(): Promise<CreatedRoom> {
  const { data, error } = await getSupabase().rpc("create_room");
  if (error) throw toRoomError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new RoomError("unknown");
  return {
    roomId: row.room_id,
    inviteToken: row.invite_token,
    inviteExpiresAt: row.invite_expires_at,
    expiresAt: row.expires_at,
  };
}

/** Join with an invite, or (token null) re-enter a room you're already in. */
export async function joinRoom(roomId: string, token: string | null, userId: string): Promise<Membership> {
  const { data, error } = await getSupabase().rpc("join_room", { p_room_id: roomId, p_token: token });
  if (error) throw toRoomError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new RoomError("unknown");
  return {
    roomId: row.room_id,
    slot: row.slot,
    expiresAt: row.expires_at,
    isCreator: row.created_by === userId,
  };
}

export async function rotateInvite(roomId: string): Promise<{ inviteToken: string; inviteExpiresAt: string }> {
  const { data, error } = await getSupabase().rpc("rotate_invite", { p_room_id: roomId });
  if (error) throw toRoomError(error);
  const row = Array.isArray(data) ? data[0] : data;
  return { inviteToken: row.invite_token, inviteExpiresAt: row.invite_expires_at };
}

export async function leaveRoom(roomId: string): Promise<void> {
  const { error } = await getSupabase().rpc("leave_room", { p_room_id: roomId });
  if (error) throw toRoomError(error);
}

/** Heartbeat while in the booth. Resolves false if this seat was released. */
export async function touchRoom(roomId: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("touch_room", { p_room_id: roomId });
  if (error) throw toRoomError(error);
  return data === true;
}

/** Creator only: free the second seat (e.g. it was taken by another device). */
export async function releaseGuestSeat(roomId: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("release_guest_seat", { p_room_id: roomId });
  if (error) throw toRoomError(error);
  return data === true;
}

/** How long a silent guest keeps their seat (mirrors the SQL migration). */
export const GUEST_SEAT_GRACE_SECONDS = 90;

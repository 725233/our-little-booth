/**
 * Invitation links keep the room id and token in the URL *fragment*
 * (`/room#r=<id>&t=<token>`). Fragments are never sent to the server, so the
 * token can't leak into server logs, analytics or Referer headers.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

export interface RoomHash {
  roomId: string | null;
  token: string | null;
}

export function parseRoomHash(hash: string): RoomHash {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const roomId = params.get("r")?.toLowerCase() ?? null;
  const token = params.get("t");
  return {
    roomId: roomId && UUID.test(roomId) ? roomId : null,
    token: token && TOKEN.test(token) ? token : null,
  };
}

export function inviteUrl(origin: string, roomId: string, token: string): string {
  return `${origin}/room#r=${roomId}&t=${token}`;
}

/** Replace the address bar with the token-free room URL. */
export function setRoomHash(roomId: string): void {
  history.replaceState(null, "", `/room#r=${roomId}`);
}

const storageKey = (roomId: string) => `olb:invite:${roomId}`;

/** The creator keeps the plaintext invite for this tab only. */
export function rememberInvite(roomId: string, token: string): void {
  try {
    sessionStorage.setItem(storageKey(roomId), token);
  } catch {
    /* storage may be unavailable (private mode); the link can be regenerated */
  }
}

export function recallInvite(roomId: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(roomId));
  } catch {
    return null;
  }
}

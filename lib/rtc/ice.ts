import { getAccessToken } from "@/lib/supabase/client";

const FALLBACK: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

export interface IceConfig {
  iceServers: RTCIceServer[];
  /** True when a TURN relay is configured (needed on strict networks). */
  turn: boolean;
}

/** Fetch short-lived ICE servers from our API; fall back to public STUN. */
export async function fetchIceConfig(): Promise<IceConfig> {
  try {
    const token = await getAccessToken();
    const res = await fetch("/api/turn", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`ICE config ${res.status}`);
    const body = (await res.json()) as { iceServers: RTCIceServer[]; turn: boolean };
    return { iceServers: body.iceServers, turn: body.turn };
  } catch (error) {
    console.warn("[ice] Using public STUN only:", error instanceof Error ? error.message : error);
    return { iceServers: FALLBACK, turn: false };
  }
}

import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

/**
 * Issues ICE servers for WebRTC. TURN credentials are short-lived and derived
 * from TURN_SHARED_SECRET with the standard "TURN REST API" scheme
 * (username = "<expiry>:<user id>", credential = base64(HMAC-SHA1(secret,
 * username))), supported by coturn (`use-auth-secret`) and most TURN hosts.
 * The secret itself never reaches the browser.
 *
 * Env (server-only):
 *   TURN_URLS            comma-separated, e.g. "turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349"
 *   TURN_SHARED_SECRET   the static auth secret configured on the TURN server
 *   TURN_TTL_SECONDS     optional, default 3600
 *   STUN_URLS            optional, comma-separated; defaults to public STUN
 */
const DEFAULT_STUN = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function POST(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return Response.json({ error: "not_configured" }, { status: 503, headers });
  }
  if (!token) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }

  // Verify the caller's Supabase session (anonymous users included).
  let userId: string | undefined;
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.auth.getClaims(token);
    if (!error) userId = data?.claims?.sub;
  } catch {
    userId = undefined; // malformed token or verification failure
  }
  if (!userId) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }

  const stun = list(process.env.STUN_URLS);
  const iceServers: RTCIceServer[] = [{ urls: stun.length ? stun : DEFAULT_STUN }];

  const turnUrls = list(process.env.TURN_URLS);
  const secret = process.env.TURN_SHARED_SECRET;
  const ttl = Math.max(300, Number(process.env.TURN_TTL_SECONDS) || 3600);
  if (turnUrls.length && secret) {
    const expiry = Math.floor(Date.now() / 1000) + ttl;
    const username = `${expiry}:${userId}`;
    const credential = createHmac("sha1", secret).update(username).digest("base64");
    iceServers.push({ urls: turnUrls, username, credential });
  }

  return Response.json({ iceServers, ttl, turn: iceServers.length > 1 }, { headers });
}

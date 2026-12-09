import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type AnonymousSession, createAnonymousSessionEnsurer } from "./anonymous-session";

/**
 * Browser Supabase client. Uses only the public URL and publishable key;
 * every privileged operation goes through RLS or SECURITY DEFINER functions.
 * A service-role key must never be used in browser code.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** True only when real-looking values are present (not empty or placeholder text). */
export const isSupabaseConfigured = Boolean(url && /^https?:\/\/\S+$/.test(url) && key && key.length > 30);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!url || !key) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  client ??= createBrowserClient(url, key);
  return client;
}

let ensureSession: (() => Promise<AnonymousSession>) | null = null;

/**
 * Make sure this browser has an (anonymous) Supabase session. The session is
 * remembered, so returning to a room on the same device keeps your seat.
 * Concurrent calls share a single sign-in (never two identities).
 */
export function ensureAnonymousSession(): Promise<AnonymousSession> {
  const supabase = getSupabase();
  // Private Realtime channels authorise with the user's JWT.
  ensureSession ??= createAnonymousSessionEnsurer(supabase.auth, () => supabase.realtime.setAuth());
  return ensureSession();
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token ?? null;
}

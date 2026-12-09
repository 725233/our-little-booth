import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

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

/**
 * Make sure this browser has an (anonymous) Supabase session. The session is
 * remembered, so returning to a room on the same device keeps your seat.
 */
export async function ensureAnonymousSession(): Promise<{ userId: string; accessToken: string }> {
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  let session = data.session;
  if (!session) {
    const { data: signedIn, error } = await supabase.auth.signInAnonymously();
    if (error || !signedIn.session) {
      throw new Error(
        error?.message?.toLowerCase().includes("anonymous")
          ? "anonymous_disabled"
          : (error?.message ?? "auth_failed"),
      );
    }
    session = signedIn.session;
  }
  // Private Realtime channels authorise with the user's JWT.
  await supabase.realtime.setAuth();
  return { userId: session.user.id, accessToken: session.access_token };
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token ?? null;
}

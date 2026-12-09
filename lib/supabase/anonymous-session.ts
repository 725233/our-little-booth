import { singleFlight } from "../util/single-flight.ts";

/** The subset of supabase-js auth this needs (kept small so it can be tested). */
export interface AnonymousAuth {
  getSession(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }>;
  signInAnonymously(): Promise<{
    data: { session: { access_token: string; user: { id: string } } | null };
    error: { message?: string } | null;
  }>;
}

export interface AnonymousSession {
  userId: string;
  accessToken: string;
}

/**
 * Returns a function that makes sure this browser has exactly ONE anonymous
 * identity. Concurrent callers share the same sign-in: without this, two
 * overlapping calls on a fresh device each created a different anonymous
 * user, the first took the guest seat and the second got "room_full".
 */
export function createAnonymousSessionEnsurer(
  auth: AnonymousAuth,
  afterSignIn?: () => Promise<void>,
): () => Promise<AnonymousSession> {
  return singleFlight(async () => {
    const { data } = await auth.getSession();
    let session = data.session;
    if (!session) {
      const { data: signedIn, error } = await auth.signInAnonymously();
      if (error || !signedIn.session) {
        throw new Error(
          error?.message?.toLowerCase().includes("anonymous") ? "anonymous_disabled" : (error?.message ?? "auth_failed"),
        );
      }
      session = signedIn.session;
    }
    await afterSignIn?.();
    return { userId: session.user.id, accessToken: session.access_token };
  });
}

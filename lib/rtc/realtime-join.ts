import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

/**
 * Join a private Supabase Realtime channel reliably.
 *
 * Two things can make an authorised member's join fail transiently:
 *  1. Token timing: `subscribe()` opens the socket and starts an async token
 *     refresh while the join payload is being built. We open the socket and
 *     await `setAuth()` first, so the join always carries the user's JWT.
 *  2. Cold starts: the first join on a fresh Realtime connection can be
 *     refused with "Unauthorized" even when RLS allows it. Retrying with
 *     backoff (on a brand-new channel object) recovers.
 *
 * A user who really isn't allowed (RLS denies them) is refused on every
 * attempt, so retrying doesn't weaken anything.
 */
export type JoinStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED" | "CANCELLED";

export interface JoinOptions {
  /** Channel config; `private: true` is always enforced. */
  config?: Record<string, unknown>;
  /** Attach listeners before subscribing (called for every attempt's channel). */
  setup?: (channel: RealtimeChannel) => void;
  /** Status changes after a successful join (e.g. CLOSED, re-SUBSCRIBED). */
  onLaterStatus?: (status: string, error?: string) => void;
  /** Called before each retry with the reason the previous attempt failed. */
  onRetry?: (attempt: number, status: JoinStatus, error: string) => void;
  isCancelled?: () => boolean;
  /** Waits before each retry, in ms. Its length is the number of retries. */
  retryDelays?: number[];
  timeoutMs?: number;
}

export type JoinResult =
  | { status: "SUBSCRIBED"; channel: RealtimeChannel; attempts: number }
  | { status: Exclude<JoinStatus, "SUBSCRIBED">; channel: null; attempts: number; error: string };

const DEFAULT_RETRY_DELAYS = [500, 1500, 3000];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function joinPrivateChannel(
  supabase: SupabaseClient,
  topic: string,
  options: JoinOptions = {},
): Promise<JoinResult> {
  const { config = {}, setup, onLaterStatus, onRetry, isCancelled, timeoutMs = 10_000 } = options;
  const delays = options.retryDelays ?? DEFAULT_RETRY_DELAYS;
  let lastStatus: Exclude<JoinStatus, "SUBSCRIBED"> = "CHANNEL_ERROR";
  let lastError = "";

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt > 0) {
      onRetry?.(attempt, lastStatus, lastError);
      await sleep(delays[attempt - 1]);
    }
    if (isCancelled?.()) return { status: "CANCELLED", channel: null, attempts: attempt, error: "" };

    // Open the socket, then make sure the session JWT (not the publishable key)
    // is in place before the join payload is built.
    supabase.realtime.connect();
    await supabase.realtime.setAuth();
    if (isCancelled?.()) return { status: "CANCELLED", channel: null, attempts: attempt, error: "" };

    const channel = supabase.channel(topic, { config: { ...config, private: true } });
    setup?.(channel);

    const result = await new Promise<{ status: JoinStatus; error: string }>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ status: "TIMED_OUT", error: "join timed out" });
      }, timeoutMs);
      channel.subscribe((status, error) => {
        if (!settled) {
          if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            settled = true;
            clearTimeout(timer);
            resolve({ status, error: error?.message ?? "" });
          }
          return;
        }
        onLaterStatus?.(status, error?.message);
      });
    });

    if (result.status === "SUBSCRIBED") {
      if (isCancelled?.()) {
        await supabase.removeChannel(channel).catch(() => {});
        return { status: "CANCELLED", channel: null, attempts: attempt + 1, error: "" };
      }
      return { status: "SUBSCRIBED", channel, attempts: attempt + 1 };
    }

    lastStatus = result.status as Exclude<JoinStatus, "SUBSCRIBED">;
    lastError = result.error;
    // supabase.channel() reuses channels by topic, so drop the failed one.
    await supabase.removeChannel(channel).catch(() => {});
  }

  return { status: lastStatus, channel: null, attempts: delays.length + 1, error: lastError };
}

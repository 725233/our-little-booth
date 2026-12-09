"use client";

import { Camera, ExternalLink, Heart, LoaderCircle, Lock, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Button, buttonStyles } from "@/components/ui/button";
import {
  createRoom,
  joinRoom,
  leaveRoom,
  type Membership,
  ROOM_ERROR_COPY,
  RoomError,
  type RoomErrorCode,
  toRoomError,
  touchRoom,
} from "@/lib/room/api";
import { isInAppBrowser } from "@/lib/room/in-app-browser";
import { parseRoomHash, recallInvite, rememberInvite, setRoomHash } from "@/lib/room/invite";
import { ensureAnonymousSession, isSupabaseConfigured } from "@/lib/supabase/client";
import { RoomBooth } from "./room-booth";

type GateState =
  | { kind: "loading"; label: string }
  | { kind: "create"; userId: string }
  | { kind: "invite"; userId: string; roomId: string; token: string }
  | { kind: "error"; code: RoomErrorCode; retry?: { roomId: string; token: string } }
  | { kind: "room"; userId: string; membership: Membership };

/**
 * Heartbeat cadence. The seat counts as abandoned after 90s of silence
 * (SQL); hidden tabs are throttled to ~1 timer/minute in Chrome, so we keep
 * beating while hidden and leave plenty of margin.
 */
const HEARTBEAT_MS = 15_000;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center px-6 pt-6">
        <Logo back />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 pb-20 text-center">
        {children}
      </main>
    </div>
  );
}

function errorCode(error: unknown): RoomErrorCode {
  return error instanceof Error && error.message === "anonymous_disabled" ? "anonymous_disabled" : toRoomError(error).code;
}

/**
 * Entry point for private booths. Reads `#r=<room>&t=<token>` from the URL
 * fragment and signs the visitor in anonymously (once per browser).
 *
 * Seat safety:
 *  - Existing members re-enter without spending the invitation (refresh,
 *    reconnect, creator opening their own link).
 *  - A newcomer only claims the guest seat by tapping "Join", so link
 *    scanners and previews that execute JavaScript never take it.
 *  - While inside, a heartbeat keeps the seat. An abandoned guest seat can be
 *    reclaimed by the invite holder after 90 seconds (enforced in SQL); the
 *    creator's seat is never taken.
 */
export function RoomGate() {
  const [state, setState] = useState<GateState>({ kind: "loading", label: "Opening your booth…" });
  const [busy, setBusy] = useState(false);
  const [inApp] = useState(() => typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent));
  const router = useRouter();
  const resolving = useRef<Promise<void> | null>(null);

  const enter = useCallback((userId: string, membership: Membership) => {
    // Drop the token from the address bar and history once used. It stays in
    // this tab's sessionStorage so a released seat can be re-claimed.
    setRoomHash(membership.roomId);
    setState({ kind: "room", userId, membership });
  }, []);

  const resolveOnce = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState({ kind: "error", code: "not_configured" });
      return;
    }
    try {
      const { userId } = await ensureAnonymousSession();
      const { roomId, token } = parseRoomHash(window.location.hash);
      if (!roomId) {
        setState({ kind: "create", userId });
        return;
      }
      // 1. Already a member? Re-enter without spending the invitation.
      try {
        enter(userId, await joinRoom(roomId, null, userId));
        return;
      } catch (error) {
        if (toRoomError(error).code !== "invite_invalid") throw error;
      }
      // 2. A newcomer: claim the seat only on an explicit tap.
      const invite = token ?? recallInvite(roomId);
      if (!invite) {
        setState({ kind: "error", code: "invite_invalid" });
        return;
      }
      setState({ kind: "invite", userId, roomId, token: invite });
    } catch (error) {
      setState({ kind: "error", code: errorCode(error) });
    }
  }, [enter]);

  // Never run two resolutions at once.
  const resolve = useCallback(() => {
    resolving.current ??= resolveOnce().finally(() => {
      resolving.current = null;
    });
    return resolving.current;
  }, [resolveOnce]);

  useEffect(() => {
    const initial = setTimeout(() => void resolve(), 0);
    const onHash = () => void resolve();
    window.addEventListener("hashchange", onHash);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("hashchange", onHash);
    };
  }, [resolve]);

  async function handleJoin(userId: string, roomId: string, token: string) {
    if (busy) return;
    setBusy(true);
    try {
      const membership = await joinRoom(roomId, token, userId);
      rememberInvite(roomId, token);
      enter(userId, membership);
    } catch (error) {
      const code = errorCode(error);
      setState({ kind: "error", code, retry: code === "room_full" ? { roomId, token } : undefined });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(userId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const room = await createRoom();
      rememberInvite(room.roomId, room.inviteToken);
      enter(userId, { roomId: room.roomId, slot: "left", expiresAt: room.expiresAt, isCreator: true });
    } catch (error) {
      setState({ kind: "error", code: toRoomError(error).code });
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave(roomId: string) {
    try {
      await leaveRoom(roomId);
    } catch (error) {
      if (!(error instanceof RoomError)) console.warn("[room] leave failed");
    }
    router.push("/");
  }

  // Heartbeat: keeps the seat while you're here. If the seat was released
  // (this tab slept and the invite holder reclaimed it, or the creator freed
  // it), try to re-claim it with the invitation; otherwise show why.
  const roomId = state.kind === "room" ? state.membership.roomId : null;
  const userId = state.kind === "room" ? state.userId : null;
  useEffect(() => {
    if (!roomId || !userId) return;
    let stopped = false;
    let running = false;
    const beat = async () => {
      // Beat even when hidden: a backgrounded tab can still be on the call.
      if (stopped || running) return;
      running = true;
      try {
        const stillMember = await touchRoom(roomId);
        if (stillMember || stopped) return;
        try {
          const membership = await joinRoom(roomId, recallInvite(roomId), userId);
          if (!stopped) setState({ kind: "room", userId, membership });
        } catch (error) {
          if (!stopped) setState({ kind: "error", code: toRoomError(error).code });
        }
      } catch {
        /* offline or transient: try again on the next beat */
      } finally {
        running = false;
      }
    };
    const timer = setInterval(() => void beat(), HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [roomId, userId]);

  if (state.kind === "room") {
    return (
      <RoomBooth
        key={state.membership.roomId}
        roomId={state.membership.roomId}
        userId={state.userId}
        slot={state.membership.slot}
        isAuthority={state.membership.isCreator}
        onLeave={() => void handleLeave(state.membership.roomId)}
      />
    );
  }

  if (state.kind === "loading") {
    return (
      <Shell>
        <LoaderCircle className="size-8 animate-spin text-cherry" aria-hidden />
        <p className="mt-4 font-hand text-3xl text-ink" role="status">
          {state.label}
        </p>
      </Shell>
    );
  }

  const inAppHint = inApp ? (
    <p className="mt-6 flex items-start gap-2 rounded-2xl bg-blush/60 px-4 py-3 text-left text-xs leading-relaxed text-ink-soft">
      <ExternalLink className="mt-0.5 size-4 shrink-0 text-cherry" aria-hidden />
      <span>
        You&apos;re in an app&apos;s built-in browser, which may block the camera. For the best booth, use the menu
        (⋯) to <strong>open this link in Safari or Chrome</strong> before joining.
      </span>
    </p>
  ) : null;

  if (state.kind === "invite") {
    const { userId: uid, roomId: rid, token } = state;
    return (
      <Shell>
        <p className="font-hand text-3xl text-cherry">you&apos;re invited</p>
        <h1 className="mt-2 font-display text-4xl tracking-tight">
          Step into <em className="text-cherry">our</em> booth
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-ink-soft">
          Someone saved you a seat in their private photobooth. It&apos;s just for the two of you, and your photos travel
          directly between your devices.
        </p>
        {inAppHint}
        <Button size="lg" className="mt-8" onClick={() => void handleJoin(uid, rid, token)} disabled={busy}>
          {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Heart className="size-5" aria-hidden />}
          Join the booth
        </Button>
      </Shell>
    );
  }

  if (state.kind === "error") {
    const copy = ROOM_ERROR_COPY[state.code];
    const retry = state.retry;
    return (
      <Shell>
        <span className="grid size-14 place-items-center rounded-full bg-blush text-cherry">
          <Lock className="size-6" aria-hidden />
        </span>
        <h1 className="mt-5 font-display text-3xl tracking-tight">{copy.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{copy.body}</p>
        {state.code === "room_full" && inAppHint}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {retry ? (
            <Button
              onClick={() => {
                setState({ kind: "loading", label: "Trying again…" });
                void ensureAnonymousSession()
                  .then(({ userId: uid }) => handleJoin(uid, retry.roomId, retry.token))
                  .catch((error) => setState({ kind: "error", code: errorCode(error) }));
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
              Try again
            </Button>
          ) : (
            <Button
              onClick={() => {
                history.replaceState(null, "", "/room");
                void resolve();
              }}
            >
              <Heart className="size-4" aria-hidden />
              Open a new booth
            </Button>
          )}
          <Link href="/booth" className={buttonStyles({ variant: "secondary" })}>
            <Camera className="size-4" aria-hidden />
            Use the solo booth
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <p className="font-hand text-3xl text-cherry">just the two of you</p>
      <h1 className="mt-2 font-display text-4xl tracking-tight">
        Open a <em className="text-cherry">private</em> booth
      </h1>
      <p className="mt-4 text-sm leading-relaxed text-ink-soft">
        You&apos;ll get a link to send your person. No accounts, no sign-ups. The booth is only for the two of you and
        closes after 24 hours. Your photos travel directly between your devices.
      </p>
      <Button size="lg" className="mt-8" onClick={() => void handleCreate(state.userId)} disabled={busy}>
        {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Heart className="size-5" aria-hidden />}
        Create our booth
      </Button>
      <Link href="/booth" className="mt-5 text-sm text-ink-soft underline-offset-4 hover:text-cherry hover:underline">
        or practise in the solo booth
      </Link>
    </Shell>
  );
}

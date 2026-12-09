"use client";

import { Camera, Heart, LoaderCircle, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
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
} from "@/lib/room/api";
import { parseRoomHash, rememberInvite, setRoomHash } from "@/lib/room/invite";
import { ensureAnonymousSession, isSupabaseConfigured } from "@/lib/supabase/client";
import { RoomBooth } from "./room-booth";

type GateState =
  | { kind: "loading"; label: string }
  | { kind: "create"; userId: string }
  | { kind: "error"; code: RoomErrorCode }
  | { kind: "room"; userId: string; membership: Membership };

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

/**
 * Entry point for private booths. Reads `#r=<room>&t=<token>` from the URL
 * fragment, signs the visitor in anonymously, and creates/joins the room via
 * SECURITY DEFINER functions that enforce membership and the two-person limit.
 */
export function RoomGate() {
  const [state, setState] = useState<GateState>({ kind: "loading", label: "Opening your booth…" });
  const [creating, setCreating] = useState(false);
  const router = useRouter();

  const resolve = useCallback(async () => {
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
      setState({ kind: "loading", label: token ? "Joining the booth…" : "Opening your booth…" });
      const membership = await joinRoom(roomId, token, userId);
      // Drop the token from the address bar and history once used.
      setRoomHash(roomId);
      setState({ kind: "room", userId, membership });
    } catch (error) {
      const code = error instanceof Error && error.message === "anonymous_disabled" ? "anonymous_disabled" : toRoomError(error).code;
      setState({ kind: "error", code });
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => void resolve(), 0);
    const onHash = () => void resolve();
    window.addEventListener("hashchange", onHash);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("hashchange", onHash);
    };
  }, [resolve]);

  async function handleCreate(userId: string) {
    setCreating(true);
    try {
      const room = await createRoom();
      rememberInvite(room.roomId, room.inviteToken);
      setRoomHash(room.roomId);
      setState({
        kind: "room",
        userId,
        membership: { roomId: room.roomId, slot: "left", expiresAt: room.expiresAt, isCreator: true },
      });
    } catch (error) {
      setState({ kind: "error", code: toRoomError(error).code });
    } finally {
      setCreating(false);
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

  if (state.kind === "error") {
    const copy = ROOM_ERROR_COPY[state.code];
    return (
      <Shell>
        <span className="grid size-14 place-items-center rounded-full bg-blush text-cherry">
          <Lock className="size-6" aria-hidden />
        </span>
        <h1 className="mt-5 font-display text-3xl tracking-tight">{copy.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{copy.body}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button
            onClick={() => {
              history.replaceState(null, "", "/room");
              void resolve();
            }}
          >
            <Heart className="size-4" aria-hidden />
            Open a new booth
          </Button>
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
      <Button size="lg" className="mt-8" onClick={() => void handleCreate(state.userId)} disabled={creating}>
        {creating ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Heart className="size-5" aria-hidden />}
        Create our booth
      </Button>
      <Link href="/booth" className="mt-5 text-sm text-ink-soft underline-offset-4 hover:text-cherry hover:underline">
        or practise in the solo booth
      </Link>
    </Shell>
  );
}

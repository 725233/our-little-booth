"use client";

import { Armchair, Check, Copy, Heart, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { releaseGuestSeat, rotateInvite, ROOM_ERROR_COPY, toRoomError } from "@/lib/room/api";
import { inviteUrl, recallInvite, rememberInvite } from "@/lib/room/invite";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older Safari / insecure contexts: fall back to a hidden textarea.
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  }
}

/** Shown to the room creator while waiting for their person. */
export function InviteCard({ roomId }: { roomId: string }) {
  const [token, setToken] = useState<string | null>(() =>
    typeof window === "undefined" ? null : recallInvite(roomId),
  );
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seatNote, setSeatNote] = useState<string | null>(null);
  const link = token && typeof window !== "undefined" ? inviteUrl(window.location.origin, roomId, token) : null;

  async function handleCopy() {
    if (!link) return;
    const ok = await copyText(link);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2200);
  }

  async function handleNewLink() {
    setBusy(true);
    setError(null);
    try {
      const fresh = await rotateInvite(roomId);
      rememberInvite(roomId, fresh.inviteToken);
      setToken(fresh.inviteToken);
    } catch (e) {
      setError(ROOM_ERROR_COPY[toRoomError(e).code].body);
    } finally {
      setBusy(false);
    }
  }

  async function handleFreeSeat() {
    setBusy(true);
    setError(null);
    setSeatNote(null);
    try {
      const freed = await releaseGuestSeat(roomId);
      setSeatNote(freed ? "Seat freed. Ask them to tap the link again." : "The second seat is already free.");
    } catch (e) {
      setError(ROOM_ERROR_COPY[toRoomError(e).code].body);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="invite-heading"
      className="animate-rise w-full rounded-3xl bg-paper/80 p-5 shadow-soft ring-1 ring-ink/5 sm:p-6"
    >
      <div className="flex items-center gap-2">
        <Heart className="size-4 text-cherry" fill="currentColor" strokeWidth={0} aria-hidden />
        <h2 id="invite-heading" className="text-sm font-semibold">
          Invite your person
        </h2>
      </div>
      <p className="mt-1.5 text-sm text-ink-soft">
        Send them this private link. It works for one person and expires in 24 hours.
      </p>

      {link ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            readOnly
            value={link}
            aria-label="Invitation link"
            onFocus={(e) => e.currentTarget.select()}
            className="h-11 min-w-0 flex-1 truncate rounded-full bg-cream px-4 text-sm text-ink-soft ring-1 ring-ink/10 outline-none focus:ring-2 focus:ring-cherry/50"
          />
          <Button onClick={handleCopy}>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {copied ? "Copied!" : "Copy Invitation Link"}
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink-soft">
          For your privacy the link is only shown in the tab that created it.
        </p>
      )}

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={handleNewLink}
          disabled={busy}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft transition-colors hover:text-cherry disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden />
          {link ? "Make a new link (the old one stops working)" : "Create a fresh link"}
        </button>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={handleFreeSeat}
          disabled={busy}
          title="Use this if your person sees “This booth is already full”"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft transition-colors hover:text-cherry disabled:opacity-50"
        >
          <Armchair className="size-3.5" aria-hidden />
          They see &ldquo;booth full&rdquo;? Free the second seat
        </button>
      </div>
      {seatNote && (
        <p className="mt-2 text-xs text-ink-soft" role="status">
          {seatNote}
        </p>
      )}
      {error && (
        <p className="mt-2 text-xs text-cherry-deep" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

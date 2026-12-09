import type { ConnectionStatus } from "@/lib/rtc/room-connection";

const COPY: Record<ConnectionStatus, { label: string; tone: string; pulse?: boolean }> = {
  joining: { label: "Joining…", tone: "bg-[#f2c46d]", pulse: true },
  waiting: { label: "Waiting for your person", tone: "bg-[#f2c46d]", pulse: true },
  connecting: { label: "Connecting…", tone: "bg-[#f2c46d]", pulse: true },
  connected: { label: "Connected", tone: "bg-[#7fbf6a]" },
  reconnecting: { label: "Reconnecting…", tone: "bg-[#f2c46d]", pulse: true },
  "peer-left": { label: "Your person disconnected", tone: "bg-rose" },
  failed: { label: "Connection lost", tone: "bg-cherry" },
  error: { label: "Can't reach the booth", tone: "bg-cherry" },
};

export function ConnectionPill({ status }: { status: ConnectionStatus }) {
  const c = COPY[status];
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full bg-paper/80 px-3 py-1.5 text-xs font-medium text-ink ring-1 ring-ink/10 backdrop-blur"
      role="status"
      aria-live="polite"
    >
      <span className="relative flex size-2" aria-hidden>
        {c.pulse && <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-70 ${c.tone}`} />}
        <span className={`relative inline-flex size-2 rounded-full ${c.tone}`} />
      </span>
      {c.label}
    </span>
  );
}

import { SHOT_COUNT } from "@/lib/booth/config";
import type { SchedulePosition } from "@/lib/booth/schedule";

const cheers = ["cute!", "so in love", "one more ♡", "perfect."];

export function CountdownOverlay({ position }: { position: SchedulePosition | null }) {
  if (!position || position.kind === "finished") return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center">
      {position.kind === "waiting" && (
        <p className="animate-pop rounded-full bg-ink/55 px-5 py-2 font-hand text-3xl text-paper backdrop-blur-md">
          get ready…
        </p>
      )}

      {position.kind === "countdown" && (
        <>
          <span className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-cherry px-3 py-1 text-xs font-semibold tracking-wide text-paper shadow-soft">
            Shot {position.shot + 1} of {SHOT_COUNT}
          </span>
          <span
            key={`${position.shot}-${position.secondsLeft}`}
            className="animate-count font-display text-[clamp(6rem,22vw,11rem)] leading-none font-semibold text-paper italic [text-shadow:0_4px_30px_rgb(58_34_40/0.55)]"
            aria-hidden
          >
            {position.secondsLeft}
          </span>
        </>
      )}

      {position.kind === "review" && (
        <p
          key={position.shot}
          className="animate-pop rounded-full bg-paper/90 px-6 py-2 font-hand text-4xl text-cherry shadow-polaroid"
        >
          {cheers[position.shot % cheers.length]}
        </p>
      )}

      {/* Screen reader announcements, one per change. */}
      <p className="sr-only" aria-live="assertive">
        {position.kind === "countdown"
          ? `Shot ${position.shot + 1}: ${position.secondsLeft}`
          : position.kind === "review"
            ? `Shot ${position.shot + 1} captured`
            : "Get ready"}
      </p>
    </div>
  );
}

import { FlipHorizontal2, Volume2, VolumeX } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";

const steps = ["Pose", "Print"] as const;

export function BoothHeader({
  step,
  muted,
  onToggleMute,
  mirror,
  onToggleMirror,
  extra,
  status,
}: {
  step: 0 | 1;
  muted: boolean;
  onToggleMute: () => void;
  mirror?: boolean;
  onToggleMirror?: () => void;
  /** Extra controls (e.g. mic/camera) shown before the standard buttons. */
  extra?: ReactNode;
  /** Replaces the step indicator (e.g. a connection status pill). */
  status?: ReactNode;
}) {
  const iconButton =
    "grid size-10 place-items-center rounded-full text-ink-soft ring-1 ring-ink/10 bg-paper/70 transition-colors hover:text-cherry hover:ring-cherry/30";

  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-5 sm:px-6">
      <Logo back compact />

      {status ?? (
      <ol className="hidden items-center gap-2 text-xs font-semibold tracking-wider uppercase sm:flex" aria-label="Progress">
        {steps.map((label, i) => (
          <li key={label} className="flex items-center gap-2" aria-current={i === step ? "step" : undefined}>
            {i > 0 && <span className="h-px w-6 bg-ink/20" aria-hidden />}
            <span
              className={`grid size-6 place-items-center rounded-full text-[11px] transition-colors ${
                i <= step ? "bg-cherry text-paper" : "bg-ink/10 text-ink-soft"
              }`}
            >
              {i + 1}
            </span>
            <span className={i === step ? "text-ink" : "text-ink-soft"}>{label}</span>
          </li>
        ))}
      </ol>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {extra}
        {onToggleMirror && (
          <button
            type="button"
            onClick={onToggleMirror}
            aria-pressed={mirror}
            aria-label={mirror ? "Mirroring on" : "Mirroring off"}
            title="Mirror my camera"
            className={`${iconButton} ${mirror ? "" : "opacity-60"}`}
          >
            <FlipHorizontal2 className="size-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMute}
          aria-pressed={muted}
          aria-label={muted ? "Sound off" : "Sound on"}
          title={muted ? "Turn sound on" : "Turn sound off"}
          className={iconButton}
        >
          {muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
        </button>
      </div>
    </header>
  );
}

import type { ReactNode } from "react";

export function PanelLabel({
  children,
  live = false,
  tone = "dark",
}: {
  children: ReactNode;
  live?: boolean;
  tone?: "dark" | "light";
}) {
  return (
    <span
      className={`absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide backdrop-blur-md sm:top-3 sm:left-3 ${
        tone === "dark" ? "bg-black/35 text-paper" : "bg-paper/80 text-ink ring-1 ring-ink/10"
      }`}
    >
      {live && (
        <span className="relative flex size-1.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-cherry opacity-75" />
          <span className="relative inline-flex size-1.5 rounded-full bg-cherry" />
        </span>
      )}
      {children}
    </span>
  );
}

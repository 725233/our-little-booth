import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function OptionGroup({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-ink-soft uppercase">
        <Icon className="size-4 text-cherry" aria-hidden />
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

/** A pill toggle button used for filter and sticker choices. */
export function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-all duration-200 active:scale-95 ${
        selected
          ? "bg-ink text-paper shadow-soft"
          : "bg-paper text-ink-soft ring-1 ring-ink/10 hover:text-ink hover:ring-ink/25"
      }`}
    >
      {children}
    </button>
  );
}

import { Heart } from "lucide-react";
import Link from "next/link";

export function Logo({
  href = "/",
  back = false,
  compact = false,
}: {
  href?: string;
  back?: boolean;
  /** Hide the wordmark on small screens (busy toolbars). */
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      transitionTypes={back ? ["page-back"] : undefined}
      className="group inline-flex items-center gap-2 rounded-full"
      aria-label="Our Little Booth, home"
    >
      <span className="grid size-8 place-items-center rounded-full bg-cherry text-paper shadow-soft transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-105">
        <Heart className="size-4" fill="currentColor" strokeWidth={0} aria-hidden />
      </span>
      <span className={`font-display text-lg italic tracking-tight text-ink ${compact ? "hidden sm:inline" : ""}`}>
        Our Little Booth
      </span>
    </Link>
  );
}

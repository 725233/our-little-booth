import { Heart } from "lucide-react";
import type { CSSProperties } from "react";

type Tone = "cream" | "cherry" | "blush";

const tones: Record<Tone, { strip: string; ink: string; left: string; right: string }> = {
  cream: {
    strip: "bg-paper",
    ink: "text-ink",
    left: "from-[#f6d2d6] to-[#f3e6d3]",
    right: "from-[#f3e6d3] to-[#efc9b8]",
  },
  cherry: {
    strip: "bg-cherry",
    ink: "text-paper",
    left: "from-[#fbe3e6] to-[#f4cdb9]",
    right: "from-[#f8dfe2] to-[#e9b7c0]",
  },
  blush: {
    strip: "bg-blush",
    ink: "text-cherry-deep",
    left: "from-[#fff6ee] to-[#f6d2d6]",
    right: "from-[#fbf4ea] to-[#efc0a9]",
  },
};

/** Four little poses: [left person x/y offset, right person x/y offset]. */
const poses = [
  ["translate-x-1", "-translate-x-1"],
  ["translate-x-3 rotate-6", "-translate-x-3 -rotate-6"],
  ["-translate-y-1", "translate-y-1"],
  ["translate-x-4 rotate-12", "-translate-x-4 -rotate-12"],
] as const;

function Person({ className, tint }: { className: string; tint: string }) {
  return (
    <div className={`absolute inset-x-0 bottom-0 flex h-[88%] flex-col items-center justify-end ${className}`}>
      <div className={`aspect-square w-[40%] rounded-full ${tint}`} />
      <div className={`mt-0.5 h-[36%] w-[80%] rounded-t-full ${tint}`} />
    </div>
  );
}

/** A purely decorative illustrated four-cut strip for the landing page. */
export function SampleStrip({
  tone = "cream",
  caption,
  date,
  className = "",
  style,
}: {
  tone?: Tone;
  caption: string;
  date: string;
  className?: string;
  style?: CSSProperties;
}) {
  const t = tones[tone];
  return (
    <div
      aria-hidden
      style={style}
      className={`w-36 rounded-[3px] p-2 pb-0 shadow-polaroid sm:w-44 ${t.strip} ${className}`}
    >
      <div className="flex flex-col gap-1.5">
        {poses.map(([l, r], i) => (
          <div key={i} className="relative grid aspect-[3/2] grid-cols-2 overflow-hidden rounded-[2px]">
            <div className={`relative overflow-hidden bg-gradient-to-br ${t.left}`}>
              <Person className={l} tint="bg-[#c98d8f]/55" />
            </div>
            <div className={`relative overflow-hidden bg-gradient-to-bl ${t.right}`}>
              <Person className={r} tint="bg-[#b77474]/50" />
            </div>
            {i === 1 && (
              <Heart
                className="absolute top-1.5 left-1/2 size-3.5 -translate-x-1/2 text-cherry"
                fill="currentColor"
                strokeWidth={0}
              />
            )}
          </div>
        ))}
      </div>
      <div className={`flex flex-col items-center py-3 ${t.ink}`}>
        <span className="font-hand text-xl leading-none sm:text-2xl">{caption}</span>
        <span className="mt-1 text-[9px] tracking-[0.25em] opacity-70">{date}</span>
      </div>
    </div>
  );
}

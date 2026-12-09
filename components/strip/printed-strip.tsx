"use client";

import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { STRIP } from "@/lib/strip/renderStrip";

export interface PrintedStripHandle {
  reprint: () => void;
}

/**
 * A little photo printer: the strip canvas feeds out of the slot with a
 * stepped, mechanical motion. The canvas stays mounted while reprinting so its
 * pixels are never lost; only the CSS animation restarts.
 */
export function PrintedStrip({
  canvasRef,
  ref,
}: {
  canvasRef: Ref<HTMLCanvasElement>;
  ref?: Ref<PrintedStripHandle>;
}) {
  const feedRef = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(true);

  useImperativeHandle(ref, () => ({
    reprint() {
      const el = feedRef.current;
      if (!el) return;
      setPrinting(true);
      el.getAnimations().forEach((animation) => {
        animation.cancel();
        animation.play();
      });
    },
  }));

  return (
    <div className="flex w-[min(17rem,72vw)] flex-col items-center lg:w-[min(19rem,calc((100dvh-13rem)*0.35))]">
      {/* Printer head */}
      <div className="relative z-10 w-[112%] rounded-2xl bg-gradient-to-b from-[#4a3238] to-ink px-4 pt-3 pb-4 shadow-polaroid">
        <div className="flex items-center justify-between">
          <span className="font-hand text-lg leading-none text-paper/80">our little booth</span>
          <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-widest text-paper/60 uppercase">
            {printing ? "printing" : "ready"}
            <span
              className={`size-2 rounded-full ${printing ? "animate-pulse bg-[#f2c46d]" : "bg-[#9cc58a]"}`}
              aria-hidden
            />
          </span>
        </div>
        <div className="mt-3 h-2 rounded-full bg-black/70 shadow-[inset_0_2px_3px_rgb(0_0_0/0.6)]" />
      </div>

      {/* Paper feed: clipped at the slot so the strip appears to emerge. */}
      <div className="-mt-3 w-full overflow-hidden px-1 pb-6">
        <div
          ref={feedRef}
          className="animate-print"
          onAnimationEnd={() => setPrinting(false)}
          aria-live="polite"
          aria-busy={printing}
        >
          <canvas
            ref={canvasRef}
            width={STRIP.width}
            height={STRIP.height}
            role="img"
            aria-label="Your four-cut photostrip"
            className="block h-auto w-full rounded-[2px] shadow-polaroid"
          />
        </div>
      </div>
    </div>
  );
}

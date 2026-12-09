import { Camera, Heart, Lock } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { buttonStyles } from "@/components/ui/button";
import { SampleStrip } from "./sample-strip";

export function Hero() {
  return (
    <section className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pt-10 pb-20 sm:pt-16 lg:grid-cols-[1.1fr_1fr] lg:gap-8 lg:pt-20">
      <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
        <p className="animate-rise inline-flex items-center gap-2 rounded-full bg-paper/80 px-3.5 py-1.5 text-xs font-medium tracking-wide text-ink-soft ring-1 ring-ink/10 backdrop-blur">
          <span className="size-1.5 rounded-full bg-cherry" aria-hidden />
          A private photobooth for two · 네컷 style
        </p>

        <h1
          className="animate-rise mt-6 font-display text-[clamp(3.25rem,9vw,6.5rem)] leading-[0.92] font-medium tracking-tight text-ink [animation-delay:80ms]"
          style={{ fontVariationSettings: '"SOFT" 100, "opsz" 144' }}
        >
          Our <em className="text-cherry">Little</em>
          <br />
          Booth
        </h1>

        <p className="animate-rise mt-5 -rotate-2 font-hand text-[clamp(1.9rem,4vw,2.6rem)] leading-none text-cherry-deep [animation-delay:160ms]">
          Different places. Same moment.
        </p>

        <p className="animate-rise mt-6 max-w-md text-base leading-relaxed text-ink-soft [animation-delay:240ms]">
          Step into the booth together from wherever you are. Count down, strike four poses side by side,
          and print a little four-cut strip of the two of you.
        </p>

        <div className="animate-rise mt-9 flex flex-col items-center gap-4 [animation-delay:320ms] lg:items-start">
          <Link
            href="/booth"
            transitionTypes={["page-forward"]}
            className={buttonStyles({ size: "lg", className: "group" })}
          >
            <Camera className="size-5 transition-transform duration-300 group-hover:rotate-[-10deg]" aria-hidden />
            Enter Our Booth
          </Link>
          <Link
            href="/room"
            transitionTypes={["page-forward"]}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-cherry-deep underline-offset-4 hover:underline"
          >
            <Heart className="size-4" aria-hidden />
            Invite your person to a private booth
          </Link>
          <p className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
            <Lock className="size-3.5" aria-hidden />
            Photos travel only between your devices. Nothing is kept on a server.
          </p>
        </div>
      </div>

      <div className="relative mx-auto flex h-[30rem] w-full max-w-md items-center justify-center sm:h-[34rem]">
        {/* Soft glow behind the strips */}
        <div className="absolute inset-8 rounded-full bg-petal/40 blur-3xl" aria-hidden />

        <SampleStrip
          tone="cream"
          caption="miss you ♡"
          date="2026.02.14"
          className="animate-float absolute left-[6%] top-[6%] sm:left-[10%]"
          style={{ "--tilt": "-7deg" } as CSSProperties}
        />
        <SampleStrip
          tone="cherry"
          caption="same moment"
          date="2026.06.01"
          className="animate-float absolute right-[6%] bottom-[4%] [animation-delay:-3.5s] sm:right-[10%]"
          style={{ "--tilt": "6deg" } as CSSProperties}
        />

        <span
          className="absolute top-[2%] right-[14%] rotate-6 font-hand text-2xl text-ink-soft"
          aria-hidden
        >
          you, here
        </span>
        <span
          className="absolute bottom-[2%] left-[10%] -rotate-3 font-hand text-2xl text-ink-soft"
          aria-hidden
        >
          them, there
        </span>
      </div>
    </section>
  );
}

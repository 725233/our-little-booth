import { Heart } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Hero } from "@/components/landing/hero";
import { PageTransition } from "@/components/page-transition";

export default function Home() {
  return (
    <PageTransition>
      <div className="flex flex-1 flex-col">
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 pt-6">
          <Logo />
          <span className="hidden font-hand text-xl text-ink-soft sm:inline">for the two of us</span>
        </header>

        <main className="flex-1">
          <Hero />
          <HowItWorks />
        </main>

        <footer className="mx-auto flex w-full max-w-6xl items-center justify-center gap-1.5 px-6 pb-8 text-xs text-ink-soft">
          Made for two
          <Heart className="size-3 text-cherry" fill="currentColor" strokeWidth={0} aria-hidden />
          wherever you are
        </footer>
      </div>
    </PageTransition>
  );
}

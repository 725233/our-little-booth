"use client";

import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Plays the partner's voice. Browsers (notably iOS Safari) may refuse to
 * autoplay audio until the user taps something, so we offer a button.
 */
export function PartnerAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    const hasAudio = Boolean(stream?.getAudioTracks().length);
    audio.srcObject = hasAudio ? stream : null;
    if (!hasAudio) return;
    audio.play().then(
      () => setBlocked(false),
      () => setBlocked(true),
    );
  }, [stream]);

  return (
    <>
      <audio ref={ref} autoPlay playsInline />
      {blocked && (
        <button
          type="button"
          onClick={() => {
            void ref.current?.play().then(() => setBlocked(false));
          }}
          className="animate-pop fixed bottom-5 left-1/2 z-40 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-medium text-paper shadow-polaroid"
        >
          <Volume2 className="size-4" aria-hidden />
          Tap to hear your person
        </button>
      )}
    </>
  );
}

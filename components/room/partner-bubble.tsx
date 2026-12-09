"use client";

import { useEffect, useRef } from "react";

/** A small live window of your partner, used while customising the strip. */
export function PartnerBubble({ stream, cameraOn }: { stream: MediaStream | null; cameraOn: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) void video.play().catch(() => {});
  }, [stream]);

  if (!stream) return null;
  return (
    <div className="animate-pop fixed right-4 bottom-4 z-30 w-28 overflow-hidden rounded-2xl bg-film shadow-polaroid ring-2 ring-paper sm:w-36">
      <video ref={ref} autoPlay muted playsInline className={`aspect-[3/4] w-full object-cover ${cameraOn ? "" : "opacity-0"}`} />
      {!cameraOn && (
        <span className="absolute inset-0 grid place-items-center font-hand text-lg text-paper/80">camera off</span>
      )}
      <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-semibold text-paper">
        your person
      </span>
    </div>
  );
}

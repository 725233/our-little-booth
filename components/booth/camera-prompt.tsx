"use client";

import { Camera, CameraOff, LoaderCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CameraError, CameraStatus } from "@/hooks/useCamera";

/** Shown over the "you" side of the stage until the webcam is live. */
export function CameraPrompt({
  status,
  error,
  onStart,
  side = "left",
}: {
  status: CameraStatus;
  error: CameraError | null;
  onStart: () => void;
  side?: "left" | "right";
}) {
  return (
    <div
      className={`absolute inset-y-0 z-10 flex w-1/2 items-center justify-center p-2 sm:p-4 ${
        side === "left" ? "left-0" : "right-0"
      }`}
      // Don't let clicks here start a drag on the stage.
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="animate-pop flex w-full max-w-[17rem] flex-col items-center gap-2 rounded-2xl bg-film/85 p-3 text-center text-paper shadow-polaroid backdrop-blur-md sm:gap-3 sm:p-5">
        {status === "requesting" ? (
          <>
            <LoaderCircle className="size-7 animate-spin text-petal" aria-hidden />
            <p className="text-xs font-medium sm:text-sm" role="status">
              Waiting for camera permission…
            </p>
            <p className="hidden text-xs text-paper/60 sm:block">Look for the prompt near your address bar.</p>
          </>
        ) : error ? (
          <>
            <CameraOff className="size-7 text-petal" aria-hidden />
            <p className="text-xs font-semibold sm:text-sm" role="alert">
              {error.title}
            </p>
            <p className="hidden text-xs leading-relaxed text-paper/65 sm:block">{error.message}</p>
            <Button onClick={onStart} className="h-9 px-4 text-xs sm:h-11 sm:px-5 sm:text-sm">
              Try again
            </Button>
          </>
        ) : (
          <>
            <p className="font-hand text-xl leading-none sm:text-3xl">ready when you are</p>
            <p className="hidden items-start gap-1.5 text-left text-xs leading-relaxed text-paper/65 sm:flex">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Your video and background removal stay on this device. Nothing is recorded or uploaded.
            </p>
            <Button onClick={onStart} className="h-9 px-4 text-xs sm:h-11 sm:px-5 sm:text-sm">
              <Camera className="size-4" aria-hidden />
              Turn on camera
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

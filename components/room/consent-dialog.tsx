"use client";

import { ImageUp, ShieldCheck } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { CanvasImage } from "@/components/booth/canvas-image";

/** Explicit consent before a custom background is sent to the partner. */
export function ConsentDialog({
  image,
  onConfirm,
  onCancel,
}: {
  image: HTMLCanvasElement | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (image && !dialog.open) dialog.showModal();
    if (!image && dialog.open) dialog.close();
  }, [image]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="consent-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 text-ink shadow-polaroid backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
    >
      {image && (
        <div className="p-6">
          <div className="overflow-hidden rounded-2xl ring-1 ring-ink/10">
            <CanvasImage source={image} width={480} label="Background to share" className="block h-auto w-full" />
          </div>
          <h2 id="consent-title" className="mt-5 flex items-center gap-2 font-display text-2xl">
            <ImageUp className="size-5 text-cherry" aria-hidden />
            Share this backdrop?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Your person will receive a copy of this image so you can both stand in front of it. It&apos;s sent
            directly to them over your private connection and is never uploaded or stored by Our Little Booth.
          </p>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-soft">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Only share images you&apos;re happy for them to keep.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={onCancel}>
              Keep it private
            </Button>
            <Button onClick={onConfirm} autoFocus>
              Share with them
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

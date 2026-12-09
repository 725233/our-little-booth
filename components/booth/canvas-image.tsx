"use client";

import { useEffect, useRef } from "react";

/**
 * Displays an in-memory canvas (e.g. a captured shot) by copying it into a
 * visible canvas, optionally downscaled. Avoids data URLs or blob storage.
 */
export function CanvasImage({
  source,
  width,
  label,
  className,
}: {
  source: HTMLCanvasElement;
  /** Output width in px; height keeps the source aspect ratio. */
  width?: number;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = width ?? source.width;
    const h = Math.round((w * source.height) / source.width);
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(source, 0, 0, w, h);
  }, [source, width]);

  return <canvas ref={ref} role="img" aria-label={label} className={className} />;
}

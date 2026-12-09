import { createCanvas, get2d } from "@/lib/canvas";
import type { CapturedLayer } from "@/lib/scene/compositor";

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode image"))), type, quality),
  );
}

/**
 * A participant layer for transfer. Cut-outs need alpha: WebP where the
 * browser can encode it (Chromium, Firefox), PNG otherwise (Safari falls back
 * automatically). Opaque frames use high-quality JPEG.
 */
export function encodeLayer(layer: CapturedLayer): Promise<Blob> {
  return layer.cutout ? canvasToBlob(layer.canvas, "image/webp", 0.92) : canvasToBlob(layer.canvas, "image/jpeg", 0.92);
}

/** Canonical photos are lossless so both devices hold identical pixels. */
export function encodeShot(shot: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(shot, "image/png");
}

export async function decodeToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = createCanvas(bitmap.width, bitmap.height);
    get2d(canvas).drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

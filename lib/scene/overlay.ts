import type { PlacedOverlay } from "./feeds.ts";

/**
 * Draw an AR overlay whose rect is in camera-frame pixels, for a camera image
 * whose top-left lands at (dx, dy) drawn at `k` canvas pixels per frame pixel.
 */
export function drawPlacedOverlay(ctx: CanvasRenderingContext2D, overlay: PlacedOverlay, dx: number, dy: number, k: number): void {
  ctx.globalAlpha = overlay.alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(overlay.canvas, dx + overlay.x * k, dy + overlay.y * k, overlay.width * k, overlay.height * k);
  ctx.globalAlpha = 1;
}

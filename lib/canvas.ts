/** Shared canvas helpers used by capture and strip rendering. */

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function get2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is not available in this browser.");
  return ctx;
}

/** Draw `source` into the destination rect like CSS `object-fit: cover`. */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror = false,
): void {
  const scale = Math.max(dw / sourceWidth, dh / sourceHeight);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (sourceWidth - sw) / 2;
  const sy = (sourceHeight - sh) / 2;

  ctx.save();
  if (mirror) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Small deterministic PRNG so grain and decorations are stable between renders. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Resolve a next/font CSS variable (e.g. `--font-caveat`) to the real font
 * family string, which canvas needs because it cannot read CSS variables.
 */
export function resolveFontFamily(variable: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value ? `${value}, ${fallback}` : fallback;
}

export interface CanvasFonts {
  hand: string;
  display: string;
  sans: string;
}

/** Resolve the app's fonts and wait until the browser has loaded them. */
export async function loadCanvasFonts(): Promise<CanvasFonts> {
  const fonts: CanvasFonts = {
    hand: resolveFontFamily("--font-caveat", "cursive"),
    display: resolveFontFamily("--font-fraunces", "Georgia, serif"),
    sans: resolveFontFamily("--font-dm-sans", "system-ui, sans-serif"),
  };
  if ("fonts" in document) {
    await Promise.allSettled([
      document.fonts.load(`700 64px ${fonts.hand}`),
      document.fonts.load(`italic 400 40px ${fonts.display}`),
      document.fonts.load(`500 28px ${fonts.sans}`),
    ]);
  }
  return fonts;
}

/**
 * Safari < 16 lacks CanvasRenderingContext2D.roundRect (used by overlays and
 * placeholders). A minimal stand-in: uniform or per-corner radii, numbers only.
 */
if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function roundRect(x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
    const list = typeof radii === "number" ? [radii] : radii && Symbol.iterator in Object(radii) ? [...(radii as Iterable<number>)].map(Number) : [0];
    const [tl, tr = tl, br = tl, bl = tr] = list.map((r) => Math.max(0, Math.min(Number(r) || 0, Math.abs(w) / 2, Math.abs(h) / 2)));
    this.moveTo(x + tl, y);
    this.arcTo(x + w, y, x + w, y + h, tr);
    this.arcTo(x + w, y + h, x, y + h, br);
    this.arcTo(x, y + h, x, y, bl);
    this.arcTo(x, y, x + w, y, tl);
    this.closePath();
  };
}

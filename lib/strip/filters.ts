import { createCanvas, get2d, mulberry32 } from "@/lib/canvas";

/**
 * Photo filters are applied per-pixel rather than with `ctx.filter`, which is
 * not supported in every browser (notably older Safari). All values are
 * deterministic, so a filtered strip always looks the same.
 */
export interface FilterParams {
  brightness?: number; // added to each channel, -255..255
  contrast?: number; // multiplier around mid-grey
  saturation?: number; // 0 = mono, 1 = unchanged
  warmth?: number; // +red / -blue
  rosy?: number; // pink lift
  fade?: number; // lifts the black point, 0..80
  sepia?: number; // 0..1 blend
  grain?: number; // noise amplitude
  vignette?: number; // 0..1 edge darkening
}

export interface PhotoFilter {
  id: string;
  name: string;
  /** CSS approximation used only for the small swatch previews. */
  css: string;
  params: FilterParams | null;
}

export const PHOTO_FILTERS: PhotoFilter[] = [
  { id: "original", name: "Original", css: "none", params: null },
  {
    id: "film",
    name: "Film",
    css: "contrast(0.95) saturate(0.85) sepia(0.12)",
    params: { contrast: 1.04, saturation: 0.85, warmth: 10, fade: 26, grain: 16, vignette: 0.35 },
  },
  {
    id: "peach",
    name: "Peach",
    css: "brightness(1.06) saturate(1.05) sepia(0.15) hue-rotate(-8deg)",
    params: { brightness: 10, saturation: 1.02, warmth: 14, rosy: 12, fade: 10 },
  },
  {
    id: "dreamy",
    name: "Dreamy",
    css: "brightness(1.1) contrast(0.88) saturate(0.9)",
    params: { brightness: 16, contrast: 0.86, saturation: 0.88, rosy: 8, fade: 22 },
  },
  {
    id: "seoul",
    name: "Seoul B&W",
    css: "grayscale(1) contrast(1.12)",
    params: { saturation: 0, contrast: 1.14, brightness: 4, grain: 12, vignette: 0.25 },
  },
  {
    id: "vintage",
    name: "Vintage",
    css: "sepia(0.45) contrast(0.95) brightness(1.02)",
    params: { sepia: 0.45, contrast: 0.96, fade: 30, grain: 14, vignette: 0.45 },
  },
];

export function getFilter(id: string): PhotoFilter {
  return PHOTO_FILTERS.find((f) => f.id === id) ?? PHOTO_FILTERS[0];
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Return a filtered copy of `source` (the source is left untouched). */
export function applyFilter(source: HTMLCanvasElement, filter: PhotoFilter, seed = 1): HTMLCanvasElement {
  const { width, height } = source;
  const out = createCanvas(width, height);
  const ctx = get2d(out);
  ctx.drawImage(source, 0, 0);
  const p = filter.params;
  if (!p) return out;

  const image = ctx.getImageData(0, 0, width, height);
  const d = image.data;
  const rand = mulberry32(seed);
  const brightness = p.brightness ?? 0;
  const contrast = p.contrast ?? 1;
  const saturation = p.saturation ?? 1;
  const warmth = p.warmth ?? 0;
  const rosy = p.rosy ?? 0;
  const fade = p.fade ?? 0;
  const sepia = p.sepia ?? 0;
  const grain = p.grain ?? 0;
  const vignette = p.vignette ?? 0;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      r = (r - 128) * contrast + 128 + brightness;
      g = (g - 128) * contrast + 128 + brightness;
      b = (b - 128) * contrast + 128 + brightness;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * saturation;
      g = lum + (g - lum) * saturation;
      b = lum + (b - lum) * saturation;

      if (sepia > 0) {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r += (sr - r) * sepia;
        g += (sg - g) * sepia;
        b += (sb - b) * sepia;
      }

      r += warmth + rosy;
      g += rosy * 0.2;
      b += -warmth + rosy * 0.6;

      if (fade > 0) {
        const k = 1 - fade / 255;
        r = fade + r * k;
        g = fade + g * k;
        b = fade + b * k;
      }

      if (vignette > 0) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
        const v = 1 - vignette * Math.pow(dist, 2.2);
        r *= v;
        g *= v;
        b *= v;
      }

      if (grain > 0) {
        const n = (rand() - 0.5) * grain * 2;
        r += n;
        g += n;
        b += n;
      }

      d[i] = clamp(r);
      d[i + 1] = clamp(g);
      d[i + 2] = clamp(b);
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

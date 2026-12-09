import type { ShapeKind } from "./shapes";

/**
 * A sticker is anchored to a frame (0–3) or the footer. `ax`/`ay` are
 * fractions of that region, so packs adapt if the strip layout changes.
 */
export interface StickerPlacement {
  shape: ShapeKind;
  region: number | "footer";
  ax: number;
  ay: number;
  /** Size as a fraction of the strip width. */
  size: number;
  rotation: number;
  color: string;
}

export interface StickerPack {
  id: string;
  name: string;
  stickers: StickerPlacement[];
}

const CHERRY = "#c8243b";
const ROSE = "#e3909d";
const PETAL = "#efb8c0";
const GOLD = "#f2c46d";
const WHITE = "#fffdf9";

export const STICKER_PACKS: StickerPack[] = [
  { id: "none", name: "None", stickers: [] },
  {
    id: "hearts",
    name: "Hearts",
    stickers: [
      { shape: "heart", region: 0, ax: 0.02, ay: 0.04, size: 0.1, rotation: -14, color: CHERRY },
      { shape: "heart", region: 0, ax: 0.1, ay: 0.16, size: 0.05, rotation: 10, color: PETAL },
      { shape: "heart", region: 1, ax: 0.98, ay: 0.82, size: 0.085, rotation: 16, color: ROSE },
      { shape: "heart", region: 2, ax: 0.03, ay: 0.92, size: 0.07, rotation: -8, color: PETAL },
      { shape: "heart", region: 3, ax: 0.96, ay: 0.08, size: 0.09, rotation: 12, color: CHERRY },
      { shape: "heart", region: "footer", ax: 0.88, ay: 0.4, size: 0.06, rotation: 14, color: ROSE },
    ],
  },
  {
    id: "sparkles",
    name: "Sparkles",
    stickers: [
      { shape: "sparkle", region: 0, ax: 0.96, ay: 0.06, size: 0.1, rotation: 0, color: GOLD },
      { shape: "sparkle", region: 0, ax: 0.88, ay: 0.2, size: 0.045, rotation: 0, color: WHITE },
      { shape: "star", region: 1, ax: 0.03, ay: 0.88, size: 0.08, rotation: -12, color: GOLD },
      { shape: "sparkle", region: 2, ax: 0.97, ay: 0.5, size: 0.07, rotation: 0, color: WHITE },
      { shape: "star", region: 3, ax: 0.05, ay: 0.1, size: 0.075, rotation: 14, color: PETAL },
      { shape: "sparkle", region: 3, ax: 0.94, ay: 0.9, size: 0.09, rotation: 0, color: GOLD },
      { shape: "sparkle", region: "footer", ax: 0.12, ay: 0.32, size: 0.05, rotation: 0, color: GOLD },
    ],
  },
  {
    id: "cherries",
    name: "Cherries",
    stickers: [
      { shape: "cherry", region: 0, ax: 0.95, ay: 0.1, size: 0.12, rotation: 12, color: CHERRY },
      { shape: "heart", region: 1, ax: 0.04, ay: 0.12, size: 0.055, rotation: -12, color: PETAL },
      { shape: "cherry", region: 2, ax: 0.05, ay: 0.86, size: 0.11, rotation: -14, color: CHERRY },
      { shape: "cherry", region: 3, ax: 0.94, ay: 0.88, size: 0.1, rotation: 8, color: CHERRY },
      { shape: "cherry", region: "footer", ax: 0.1, ay: 0.36, size: 0.08, rotation: -10, color: CHERRY },
    ],
  },
  {
    id: "bows",
    name: "Ribbons",
    stickers: [
      { shape: "bow", region: 0, ax: 0.5, ay: 0.0, size: 0.13, rotation: -4, color: PETAL },
      { shape: "bow", region: 1, ax: 0.97, ay: 0.12, size: 0.08, rotation: 18, color: ROSE },
      { shape: "bow", region: 2, ax: 0.03, ay: 0.9, size: 0.08, rotation: -16, color: PETAL },
      { shape: "heart", region: 3, ax: 0.95, ay: 0.9, size: 0.06, rotation: 10, color: CHERRY },
      { shape: "bow", region: "footer", ax: 0.5, ay: 0.06, size: 0.1, rotation: 0, color: CHERRY },
    ],
  },
  {
    id: "flowers",
    name: "Daisies",
    stickers: [
      { shape: "flower", region: 0, ax: 0.04, ay: 0.08, size: 0.1, rotation: 0, color: WHITE },
      { shape: "flower", region: 0, ax: 0.14, ay: 0.03, size: 0.055, rotation: 20, color: PETAL },
      { shape: "flower", region: 1, ax: 0.97, ay: 0.86, size: 0.09, rotation: 10, color: WHITE },
      { shape: "flower", region: 2, ax: 0.96, ay: 0.1, size: 0.06, rotation: 0, color: PETAL },
      { shape: "flower", region: 3, ax: 0.04, ay: 0.9, size: 0.1, rotation: 15, color: WHITE },
      { shape: "flower", region: "footer", ax: 0.88, ay: 0.36, size: 0.065, rotation: 0, color: PETAL },
    ],
  },
];

export function getStickerPack(id: string): StickerPack {
  return STICKER_PACKS.find((p) => p.id === id) ?? STICKER_PACKS[0];
}

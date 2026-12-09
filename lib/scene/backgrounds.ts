import { createCanvas, drawCover, get2d, mulberry32 } from "@/lib/canvas";

/**
 * Shared booth backgrounds. Presets are painted procedurally (no image
 * downloads, crisp at any size, deterministic so both participants render the
 * exact same scene from just an id).
 */
export type BackgroundPresetId =
  | "pink"
  | "cream"
  | "curtain"
  | "lavender"
  | "clouds"
  | "blossom"
  | "white"
  | "black";

/** Serialisable: this is what goes into shared room state. */
export type BackgroundSelection =
  | { kind: "preset"; id: BackgroundPresetId }
  | { kind: "custom"; assetId: string }
  | { kind: "original" };

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

export interface BackgroundPreset {
  id: BackgroundPresetId;
  name: string;
  paint: Painter;
}

// ---------------------------------------------------------------- helpers

function vertical(ctx: CanvasRenderingContext2D, w: number, h: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function vignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(40,10,18,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function bokeh(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  count: number,
  rgb: string,
) {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const r = h * (0.03 + rand() * 0.1);
    const x = rand() * w;
    const y = rand() * h;
    const a = 0.12 + rand() * 0.25;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.7, `rgba(${rgb},${a * 0.6})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function blossom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, petal: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.5, r * 0.36, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#e27a93";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// --------------------------------------------------------------- painters

const paintPink: Painter = (ctx, w, h) => {
  vertical(ctx, w, h, [
    [0, "#fde6ea"],
    [1, "#f2bfca"],
  ]);
  glow(ctx, w * 0.2, h * 0.15, h * 0.9, "rgba(255,255,255,0.55)");
  bokeh(ctx, w, h, 11, 22, "255,255,255");
};

const paintCream: Painter = (ctx, w, h) => {
  vertical(ctx, w, h, [
    [0, "#fcf6ec"],
    [1, "#f0dfc6"],
  ]);
  // Faint wallpaper stripes and a soft floor line, like a studio corner.
  ctx.fillStyle = "rgba(196, 150, 110, 0.06)";
  const stripe = w / 24;
  for (let x = 0; x < w; x += stripe * 2) ctx.fillRect(x, 0, stripe, h * 0.8);
  const floor = ctx.createLinearGradient(0, h * 0.8, 0, h);
  floor.addColorStop(0, "#ecdcc2");
  floor.addColorStop(1, "#e2cdae");
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.8, w, h * 0.2);
  glow(ctx, w * 0.5, h * 0.35, h * 0.8, "rgba(255,250,240,0.5)");
  vignette(ctx, w, h, 0.12);
};

const paintCurtain: Painter = (ctx, w, h) => {
  ctx.fillStyle = "#5e0a17";
  ctx.fillRect(0, 0, w, h);

  // Velvet folds: each one dark at its edges and lit along a ridge.
  const rand = mulberry32(5);
  const folds = 13;
  let x = 0;
  for (let i = 0; i < folds; i++) {
    const fw = (w / folds) * (0.8 + rand() * 0.4);
    const g = ctx.createLinearGradient(x, 0, x + fw, 0);
    g.addColorStop(0, "#4a0712");
    g.addColorStop(0.35, "#9c1b30");
    g.addColorStop(0.5, "#c9394f");
    g.addColorStop(0.62, "#9c1b30");
    g.addColorStop(1, "#4a0712");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, fw + 1, h);
    x += fw;
  }

  // Shade top and bottom so the folds read as hanging fabric.
  vertical(ctx, w, h, [
    [0, "rgba(30,0,6,0.55)"],
    [0.25, "rgba(30,0,6,0)"],
    [0.8, "rgba(30,0,6,0)"],
    [1, "rgba(30,0,6,0.45)"],
  ]);

  // Scalloped valance with a gold trim.
  const vh = h * 0.11;
  const scallops = 9;
  const sw = w / scallops;
  ctx.fillStyle = "#7d0e20";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, vh);
  for (let i = scallops; i > 0; i--) {
    ctx.quadraticCurveTo(i * sw - sw / 2, vh + h * 0.06, (i - 1) * sw, vh);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#d9a441";
  ctx.lineWidth = Math.max(1, h * 0.008);
  ctx.beginPath();
  ctx.moveTo(w, vh);
  for (let i = scallops; i > 0; i--) {
    ctx.quadraticCurveTo(i * sw - sw / 2, vh + h * 0.06, (i - 1) * sw, vh);
  }
  ctx.stroke();

  // A warm spotlight where the couple sits.
  glow(ctx, w * 0.5, h * 0.65, h * 0.75, "rgba(255,200,180,0.22)");
  vignette(ctx, w, h, 0.35);
};

const paintLavender: Painter = (ctx, w, h) => {
  vertical(ctx, w, h, [
    [0, "#f1eafc"],
    [1, "#d6c8f0"],
  ]);
  glow(ctx, w * 0.75, h * 0.2, h * 0.9, "rgba(255,255,255,0.5)");
  bokeh(ctx, w, h, 23, 18, "250,245,255");
};

const paintClouds: Painter = (ctx, w, h) => {
  vertical(ctx, w, h, [
    [0, "#f8d6e4"],
    [0.55, "#ead9f3"],
    [1, "#d8e5fb"],
  ]);
  const rand = mulberry32(42);
  const clusters = [
    [0.12, 0.25],
    [0.48, 0.12],
    [0.85, 0.3],
    [0.25, 0.72],
    [0.7, 0.8],
    [0.98, 0.65],
  ];
  for (const [cxf, cyf] of clusters) {
    const cx = cxf * w;
    const cy = cyf * h;
    const base = h * (0.09 + rand() * 0.05);
    for (let i = 0; i < 9; i++) {
      const px = cx + (rand() - 0.5) * base * 3.4;
      const py = cy + (rand() - 0.6) * base * 0.9;
      const r = base * (0.6 + rand() * 0.7);
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.55, "rgba(255,255,255,0.75)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
};

const paintBlossom: Painter = (ctx, w, h) => {
  vertical(ctx, w, h, [
    [0, "#fff4f1"],
    [1, "#fbd9e2"],
  ]);
  glow(ctx, w * 0.5, h * 0.6, h * 0.8, "rgba(255,255,255,0.5)");

  const rand = mulberry32(9);
  const lw = Math.max(1.5, h * 0.016);
  const branches: [number, number, number, number, number, number, number, number][] = [
    // from-x, from-y, cp1x, cp1y, cp2x, cp2y, to-x, to-y (fractions)
    [-0.02, 0.05, 0.12, 0.1, 0.2, 0.02, 0.36, 0.14],
    [0.12, 0.09, 0.14, 0.2, 0.08, 0.26, 0.17, 0.34],
    [1.02, 0.02, 0.9, 0.14, 0.82, 0.08, 0.68, 0.18],
    [0.86, 0.1, 0.85, 0.22, 0.92, 0.28, 0.88, 0.38],
  ];
  ctx.strokeStyle = "#6e4b4f";
  ctx.lineCap = "round";
  for (const [i, b] of branches.entries()) {
    ctx.lineWidth = i % 2 === 0 ? lw : lw * 0.6;
    ctx.beginPath();
    ctx.moveTo(b[0] * w, b[1] * h);
    ctx.bezierCurveTo(b[2] * w, b[3] * h, b[4] * w, b[5] * h, b[6] * w, b[7] * h);
    ctx.stroke();

    // Blossoms clustered along the branch.
    for (let k = 0; k < 11; k++) {
      const t = 0.2 + rand() * 0.8;
      const it = 1 - t;
      const bx =
        it ** 3 * b[0] + 3 * it ** 2 * t * b[2] + 3 * it * t ** 2 * b[4] + t ** 3 * b[6];
      const by =
        it ** 3 * b[1] + 3 * it ** 2 * t * b[3] + 3 * it * t ** 2 * b[5] + t ** 3 * b[7];
      const petal = rand() > 0.5 ? "#f7c1cf" : "#fbd5df";
      blossom(
        ctx,
        bx * w + (rand() - 0.5) * h * 0.05,
        by * h + (rand() - 0.5) * h * 0.05,
        h * (0.022 + rand() * 0.018),
        rand() * Math.PI,
        petal,
      );
    }
  }

  // Drifting petals.
  for (let i = 0; i < 26; i++) {
    ctx.save();
    ctx.translate(rand() * w, h * (0.25 + rand() * 0.75));
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = `rgba(244, 170, 190, ${0.45 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, h * 0.011, h * 0.006, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
};

const paintWhite: Painter = (ctx, w, h) => {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
};

const paintBlack: Painter = (ctx, w, h) => {
  ctx.fillStyle = "#111012";
  ctx.fillRect(0, 0, w, h);
};

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: "pink", name: "Pastel pink", paint: paintPink },
  { id: "cream", name: "Warm cream", paint: paintCream },
  { id: "curtain", name: "Red velvet", paint: paintCurtain },
  { id: "lavender", name: "Lavender", paint: paintLavender },
  { id: "clouds", name: "Dreamy clouds", paint: paintClouds },
  { id: "blossom", name: "Cherry blossom", paint: paintBlossom },
  { id: "white", name: "Solid white", paint: paintWhite },
  { id: "black", name: "Solid black", paint: paintBlack },
];

export function getPreset(id: BackgroundPresetId): BackgroundPreset {
  return BACKGROUND_PRESETS.find((p) => p.id === id) ?? BACKGROUND_PRESETS[0];
}

export function backgroundKey(selection: BackgroundSelection): string {
  switch (selection.kind) {
    case "preset":
      return `preset:${selection.id}`;
    case "custom":
      return `custom:${selection.assetId}`;
    case "original":
      return "original";
  }
}

// ---------------------------------------------------------------- caching

const cache = new Map<string, HTMLCanvasElement>();

/** A full-size, cached render of a preset (painted once, reused per frame). */
export function presetCanvas(id: BackgroundPresetId, width: number, height: number): HTMLCanvasElement {
  const key = `${id}:${width}x${height}`;
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = createCanvas(width, height);
    getPreset(id).paint(get2d(canvas), width, height);
    cache.set(key, canvas);
  }
  return canvas;
}

/** Paint a preset straight into an existing canvas (used for thumbnails). */
export function paintPresetInto(canvas: HTMLCanvasElement, id: BackgroundPresetId): void {
  getPreset(id).paint(get2d(canvas), canvas.width, canvas.height);
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * Decode an uploaded image into a scene-sized canvas (object-fit: cover).
 * Stays in memory; the file itself is never stored or sent anywhere.
 */
export async function imageFileToBackground(file: File, width: number, height: number): Promise<HTMLCanvasElement> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("That image is over 20 MB. Please pick a smaller one.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = createCanvas(width, height);
    drawCover(get2d(canvas), bitmap, bitmap.width, bitmap.height, 0, 0, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

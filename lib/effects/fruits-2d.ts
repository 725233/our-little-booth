import { createCanvas, get2d, mulberry32 } from "../canvas.ts";
import { getFilter } from "../strip/filters.ts";
import type { LookId } from "./catalog.ts";
import type { FacePose } from "./face-pose.ts";
import { STUDIO_FILTER } from "./grade-shader.ts";
import type { CharacterRendererLike, GradeSettings, RenderedRegion, RenderOptions, SecondaryMotion } from "./runtime.ts";

/**
 * Lightweight 2D fallbacks (Phase 4C). Used when WebGL isn't available, and
 * per feed when a device can't keep up with the 3D hoods even at the lowest
 * render scale. Each fruit is a flat, shaded drawing with the same
 * silhouette and signature detail as its 3D model; the face window is cut
 * by the caller exactly as for the 3D look. Colour looks use canvas filters
 * where the browser supports them; skin smoothing needs the GPU and is
 * skipped here.
 *
 * Units: face widths, origin at the pose anchor (between the cheekbones),
 * +u towards frame-right, +v down. Only head roll is applied: a flat drawing
 * that foreshortened with yaw would look like a cardboard cut-out.
 */

type Ctx = CanvasRenderingContext2D;

/** How far each hood reaches from the anchor: [left, top, right, bottom] in face widths. */
export const FRUIT_EXTENT: Record<LookId, readonly [number, number, number, number]> = {
  strawberry: [0.95, 1.45, 0.95, 1.05],
  blueberry: [0.95, 1.1, 0.95, 0.95],
  peach: [0.95, 1.3, 0.95, 1.0],
  avocado: [0.95, 1.5, 0.95, 1.05],
  banana: [0.95, 1.75, 0.85, 1.55],
};

function radial(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function leafShape(ctx: Ctx, length: number, width: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(length * 0.45, -width, length, 0);
  ctx.quadraticCurveTo(length * 0.45, width, 0, 0);
  ctx.closePath();
}

function strawberry(ctx: Ctx) {
  ctx.beginPath();
  ctx.moveTo(0, -0.98);
  ctx.bezierCurveTo(0.62, -1.06, 0.9, -0.72, 0.84, -0.18);
  ctx.bezierCurveTo(0.78, 0.42, 0.36, 0.94, 0, 1.0);
  ctx.bezierCurveTo(-0.36, 0.94, -0.78, 0.42, -0.84, -0.18);
  ctx.bezierCurveTo(-0.9, -0.72, -0.62, -1.06, 0, -0.98);
  ctx.closePath();
  ctx.fillStyle = radial(ctx, -0.25, -0.45, 1.5, [
    [0, "#ff6f72"],
    [0.45, "#e4283f"],
    [1, "#9e0f27"],
  ]);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Golden-angle seeds.
  ctx.fillStyle = "#f6cf55";
  for (let i = 0; i < 90; i++) {
    const r = 0.9 * Math.sqrt((i + 0.5) / 90);
    const a = i * 2.39996;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r, Math.sin(a) * r * 1.1, 0.018, 0.026, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Leaves and stem.
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(0, -0.96);
    ctx.rotate(Math.PI + (i / 5) * Math.PI);
    leafShape(ctx, 0.42, 0.13);
    ctx.fillStyle = i % 2 ? "#3f9d4a" : "#58b85a";
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#3a8a3f";
  ctx.fillRect(-0.03, -1.32, 0.06, 0.34);
}

function blueberry(ctx: Ctx) {
  ctx.beginPath();
  ctx.ellipse(0, -0.05, 0.86, 0.82, 0, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, -0.3, -0.4, 1.4, [
    [0, "#5a6fa6"],
    [0.5, "#2f4177"],
    [1, "#18203f"],
  ]);
  ctx.fill();
  ctx.save();
  ctx.clip();
  const rand = mulberry32(5);
  for (let i = 0; i < 26; i++) {
    const x = (rand() - 0.5) * 1.7;
    const y = (rand() - 0.5) * 1.6 - 0.05;
    const r = 0.08 + rand() * 0.14;
    ctx.fillStyle = radial(ctx, x, y, r, [
      [0, "rgba(175, 195, 230, 0.28)"],
      [1, "rgba(175, 195, 230, 0)"],
    ]);
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
  // Star crown with its dark dimple.
  ctx.save();
  ctx.translate(0, -0.74);
  ctx.scale(1, 0.55);
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 0.28 : 0.11;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.fillStyle = "#4b4070";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 0.085, 0, Math.PI * 2);
  ctx.fillStyle = "#15112a";
  ctx.fill();
  ctx.restore();
}

function peach(ctx: Ctx) {
  ctx.beginPath();
  ctx.moveTo(0, -0.86);
  ctx.bezierCurveTo(0.55, -1.08, 0.92, -0.6, 0.86, -0.05);
  ctx.bezierCurveTo(0.8, 0.6, 0.4, 0.96, 0, 0.96);
  ctx.bezierCurveTo(-0.4, 0.96, -0.8, 0.6, -0.86, -0.05);
  ctx.bezierCurveTo(-0.92, -0.6, -0.55, -1.08, 0, -0.86);
  ctx.closePath();
  ctx.fillStyle = radial(ctx, 0.3, 0.4, 1.4, [
    [0, "#ffc27a"],
    [0.5, "#ff9f6e"],
    [1, "#e2614f"],
  ]);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = radial(ctx, -0.45, -0.45, 0.8, [
    [0, "rgba(232, 80, 82, 0.55)"],
    [1, "rgba(232, 80, 82, 0)"],
  ]);
  ctx.fillRect(-1, -1.1, 2, 2.2);
  // The cleft.
  ctx.strokeStyle = "rgba(170, 60, 50, 0.35)";
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(0.02, -0.86);
  ctx.quadraticCurveTo(0.22, -0.5, 0.32, -0.12);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#6b4a2b";
  ctx.fillRect(-0.025, -1.08, 0.05, 0.24);
  ctx.save();
  ctx.translate(0.02, -0.98);
  ctx.rotate(-0.35);
  leafShape(ctx, 0.46, 0.15);
  ctx.fillStyle = "#5aa64a";
  ctx.fill();
  ctx.restore();
}

function avocado(ctx: Ctx) {
  const outline = (k: number) => {
    ctx.beginPath();
    ctx.moveTo(0, -1.36 * k);
    ctx.bezierCurveTo(0.42 * k, -1.36 * k, 0.5 * k, -0.7 * k, 0.72 * k, -0.25 * k);
    ctx.bezierCurveTo(1.0 * k, 0.3 * k, 0.82 * k, 0.98 * k, 0, 0.98 * k);
    ctx.bezierCurveTo(-0.82 * k, 0.98 * k, -1.0 * k, 0.3 * k, -0.72 * k, -0.25 * k);
    ctx.bezierCurveTo(-0.5 * k, -0.7 * k, -0.42 * k, -1.36 * k, 0, -1.36 * k);
    ctx.closePath();
  };
  outline(1);
  ctx.fillStyle = "#2f4a17";
  ctx.fill();
  outline(0.88);
  ctx.fillStyle = radial(ctx, 0, 0.05, 1.1, [
    [0, "#f1f5b0"],
    [0.55, "#d2e57a"],
    [1, "#93bf45"],
  ]);
  ctx.fill();
  ctx.fillStyle = "#5a3a1a";
  ctx.fillRect(-0.025, -1.5, 0.05, 0.18);
}

function banana(ctx: Ctx) {
  // Same crescent spine as the 3D banana (x right, y up → v = −y).
  const spine: [number, number][] = [
    [0.66, 1.42],
    [0.22, 1.04],
    [-0.08, 0.38],
    [-0.1, -0.3],
    [0.1, -0.94],
    [0.44, -1.34],
    [0.62, -1.56],
  ];
  const n = 40;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (spine.length - 1);
    const k = Math.min(spine.length - 2, Math.floor(t));
    const f = t - k;
    const p0 = spine[Math.max(0, k - 1)];
    const p1 = spine[k];
    const p2 = spine[k + 1];
    const p3 = spine[Math.min(spine.length - 1, k + 2)];
    const cr = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
    pts.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
  }
  const radiusAt = (t: number) => (t > 0.86 ? 0.09 : 0.06 + 0.76 * Math.pow(Math.sin(Math.PI * (t / 0.86)), 0.85));
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const r = radiusAt(i / n);
    left.push([pts[i][0] - (dy / len) * r, pts[i][1] + (dx / len) * r]);
    right.push([pts[i][0] + (dy / len) * r, pts[i][1] - (dx / len) * r]);
  }
  ctx.beginPath();
  [...left, ...right.reverse()].forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, -y) : ctx.lineTo(x, -y)));
  ctx.closePath();
  const g = ctx.createLinearGradient(-0.9, 0, 0.8, 0);
  g.addColorStop(0, "#e2b52c");
  g.addColorStop(0.35, "#fbe169");
  g.addColorStop(0.7, "#f6d046");
  g.addColorStop(1, "#c9961c");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Green towards the stalk, brown tip.
  ctx.fillStyle = radial(ctx, 0.55, -1.5, 0.7, [
    [0, "rgba(120, 150, 40, 0.85)"],
    [1, "rgba(120, 150, 40, 0)"],
  ]);
  ctx.fillRect(-1, -2, 2, 1.4);
  ctx.fillStyle = radial(ctx, 0.66, 1.42, 0.18, [
    [0, "#4a3016"],
    [1, "rgba(74, 48, 22, 0)"],
  ]);
  ctx.fillRect(0.3, 1.1, 0.7, 0.7);
  // One ridge line.
  ctx.strokeStyle = "rgba(170, 130, 30, 0.35)";
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x + 0.25, -y) : ctx.lineTo(x + 0.25 * Math.sin((Math.PI * i) / n), -y)));
  ctx.stroke();
  ctx.restore();
}

const DRAW: Record<LookId, (ctx: Ctx) => void> = { strawberry, blueberry, peach, avocado, banana };

/** Head roll on screen (radians), from the pose quaternion. */
export function screenRoll(pose: FacePose): number {
  const [x, y, z, w] = pose.rotation;
  return -Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z));
}

/** Draw `look` with its anchor at (px, py) in `ctx` pixels, `size` pixels per face width. */
export function drawFruit2D(ctx: Ctx, look: LookId, px: number, py: number, size: number, roll: number): void {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(roll);
  ctx.scale(size, size);
  ctx.shadowColor = "rgba(60, 20, 30, 0.25)";
  ctx.shadowBlur = size * 0.05;
  ctx.shadowOffsetY = size * 0.02;
  DRAW[look](ctx);
  ctx.restore();
}

let filterSupport: boolean | null = null;

/** Canvas `filter` works (it's missing or a no-op in some Safari versions). */
function canvasFiltersWork(): boolean {
  if (filterSupport !== null) return filterSupport;
  try {
    const c = createCanvas(1, 1);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx || !("filter" in ctx)) return (filterSupport = false);
    const probe = createCanvas(1, 1);
    const pctx = get2d(probe);
    pctx.fillStyle = "#000";
    pctx.fillRect(0, 0, 1, 1);
    ctx.filter = "invert(1)";
    ctx.drawImage(probe, 0, 0);
    filterSupport = ctx.getImageData(0, 0, 1, 1).data[0] > 200;
  } catch {
    filterSupport = false;
  }
  return filterSupport;
}

/**
 * A CharacterRendererLike that needs no WebGL: 2D fruit hoods, and colour
 * looks / warm light / soft glow via canvas filters (when supported).
 */
export class Canvas2DRenderer implements CharacterRendererLike {
  private readonly canvas = createCanvas(1, 1);
  private readonly graded = createCanvas(1, 1);

  render(look: LookId, pose: FacePose, _motion: SecondaryMotion, options: RenderOptions): RenderedRegion | null {
    const [l, t, r, b] = FRUIT_EXTENT[look];
    // Rotation can swing any corner out: use the radius of the farthest one.
    const reach = Math.hypot(Math.max(l, r), Math.max(t, b)) * pose.size;
    const margin = Math.max(options.frameWidth, options.frameHeight) * 0.5;
    const x0 = Math.max(-margin, pose.x - reach);
    const y0 = Math.max(-margin, pose.y - reach);
    const x1 = Math.min(options.frameWidth + margin, pose.x + reach);
    const y1 = Math.min(options.frameHeight + margin, pose.y + reach);
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const s = options.scale;
    const w = Math.max(1, Math.round((x1 - x0) * s));
    const h = Math.max(1, Math.round((y1 - y0) * s));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = get2d(this.canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const k = w / (x1 - x0);
    drawFruit2D(ctx, look, (pose.x - x0) * k, (pose.y - y0) * k, pose.size * k, screenRoll(pose));
    return { source: this.canvas, sx: 0, sy: 0, sw: w, sh: h, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }

  grade(source: HTMLCanvasElement, settings: GradeSettings): RenderedRegion | null {
    const color = settings.color && settings.colorAmount > 0 ? getFilter(STUDIO_FILTER[settings.color]).css : null;
    const { warm, glow } = settings.beauty;
    if ((!color && warm <= 0 && glow <= 0) || !canvasFiltersWork()) return null;
    const { width, height } = source;
    if (this.graded.width !== width || this.graded.height !== height) {
      this.graded.width = width;
      this.graded.height = height;
    }
    const ctx = get2d(this.graded);
    ctx.globalCompositeOperation = "copy";
    ctx.globalAlpha = 1;
    ctx.filter = "none";
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    if (color && color !== "none") {
      ctx.globalAlpha = settings.colorAmount;
      ctx.filter = color;
      ctx.drawImage(source, 0, 0);
    }
    if (warm > 0) {
      ctx.globalAlpha = warm;
      ctx.filter = "sepia(0.22) saturate(1.08)";
      ctx.drawImage(this.graded, 0, 0);
    }
    if (glow > 0) {
      ctx.globalAlpha = glow * 0.22;
      ctx.globalCompositeOperation = "screen";
      ctx.filter = `blur(${Math.max(2, Math.round(width / 120))}px)`;
      ctx.drawImage(this.graded, 0, 0);
    }
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    return { source: this.graded, sx: 0, sy: 0, sw: width, sh: height, x: 0, y: 0, width, height };
  }
}

import type { OverlayId } from "./catalog.ts";
import { type FaceObservation, type FeatureName, featurePoint, rotateVec } from "./face-pose.ts";

/**
 * Lightweight 2D accessories (ears, noses, crowns, bows, glasses, blush,
 * floating hearts, sparkles). Original drawings, no assets.
 *
 * Flat items are drawn in the face's own plane: a canvas transform built
 * from the tracked head rotation, so they tilt, turn (foreshorten) and scale
 * with the head like stickers on a mask. Local units are face widths with
 * +u towards frame-right and +v downwards. Ambient effects (hearts,
 * sparkles) float in screen space around the head.
 */

type Ctx = CanvasRenderingContext2D;
type V2 = [number, number];

/** A tracked face mapped into overlay pixels. */
export interface HeadFrame {
  face: FaceObservation;
  /** Overlay pixel = (frame pixel − origin) × scale. */
  ox: number;
  oy: number;
  scale: number;
  /** Face width in overlay pixels. */
  size: number;
  /** Projected unit axes (overlay pixels per face width): right and up (screen). */
  right: V2;
  up: V2;
  /** How much the face points at the camera (1 = straight on). */
  facing: number;
}

export function headFrame(face: FaceObservation, ox: number, oy: number, scale: number): HeadFrame {
  const q = face.pose.rotation;
  const r = rotateVec(q, [1, 0, 0]);
  const u = rotateVec(q, [0, 1, 0]);
  const f = rotateVec(q, [0, 0, 1]);
  const size = face.pose.size * scale;
  return {
    face,
    ox,
    oy,
    scale,
    size,
    right: [r[0] * size, -r[1] * size],
    up: [u[0] * size, -u[1] * size],
    facing: Math.max(0, f[2]),
  };
}

/** A feature landmark in overlay pixels. */
function pt(h: HeadFrame, name: FeatureName): V2 {
  const [x, y] = featurePoint(h.face, name);
  return [(x - h.ox) * h.scale, (y - h.oy) * h.scale];
}

const mid = (a: V2, b: V2): V2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Move `p` by (du, dv) face widths in the face plane (+v = down the face). */
function along(h: HeadFrame, p: V2, du: number, dv: number): V2 {
  return [p[0] + h.right[0] * du - h.up[0] * dv, p[1] + h.right[1] * du - h.up[1] * dv];
}

/** Draw in the face plane with the origin at `p` (units: face widths × k). */
function plane(ctx: Ctx, h: HeadFrame, p: V2, k = 1) {
  ctx.setTransform(h.right[0] * k, h.right[1] * k, -h.up[0] * k, -h.up[1] * k, p[0], p[1]);
}

/** Top of the skull, a little above the hairline landmark. */
function crownPoint(h: HeadFrame): V2 {
  return along(h, pt(h, "forehead"), 0, -0.2);
}

function radial(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function linear(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

/** A soft drop shadow in device pixels, so accessories sit on the scene. */
function softShadow(ctx: Ctx, h: HeadFrame, strength = 0.22) {
  ctx.shadowColor = `rgba(70, 20, 30, ${strength})`;
  ctx.shadowBlur = h.size * 0.04;
  ctx.shadowOffsetY = h.size * 0.012;
}

function heartPath(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.25, y + r * 0.05, x - r * 0.95, y - r * 0.95, x, y - r * 0.38);
  ctx.bezierCurveTo(x + r * 0.95, y - r * 0.95, x + r * 1.25, y + r * 0.05, x, y + r * 0.9);
  ctx.closePath();
}

function glossyHeart(ctx: Ctx, x: number, y: number, r: number, base: string, light: string) {
  heartPath(ctx, x, y, r);
  ctx.fillStyle = radial(ctx, x - r * 0.3, y - r * 0.35, r * 1.5, [
    [0, light],
    [0.55, base],
    [1, base],
  ]);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x - r * 0.42, y - r * 0.3, r * 0.2, r * 0.12, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
  ctx.fill();
}

// ------------------------------------------------------------------ ears

/** A tall rounded ear: base centred at (0, 0), pointing up (−v). */
function earShape(ctx: Ctx, w: number, hgt: number, bend = 0) {
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.bezierCurveTo(-w * 0.75, -hgt * 0.45, -w * 0.45 + bend, -hgt, bend, -hgt);
  ctx.bezierCurveTo(w * 0.45 + bend, -hgt, w * 0.75, -hgt * 0.45, w / 2, 0);
  ctx.closePath();
}

function bunny(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, top, side * 0.2, 0.08));
    ctx.rotate(side * 0.2);
    ctx.save();
    softShadow(ctx, h);
    earShape(ctx, 0.26, 0.95, side * 0.05);
    ctx.fillStyle = linear(ctx, 0, 0, 0, -0.95, [
      [0, "#f3ebe8"],
      [1, "#fffdfb"],
    ]);
    ctx.fill();
    ctx.restore();
    earShape(ctx, 0.13, 0.75, side * 0.04);
    ctx.fillStyle = linear(ctx, 0, 0, 0, -0.75, [
      [0, "#f2a3b3"],
      [1, "#ffd0da"],
    ]);
    ctx.fill();
  }
  animalNose(ctx, h, "#f59ab0", "#ffd3de", 0.075);
}

function cat(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, top, side * 0.33, 0.12));
    ctx.rotate(side * 0.32);
    ctx.save();
    softShadow(ctx, h);
    ctx.beginPath();
    ctx.moveTo(-0.17, 0.04);
    ctx.quadraticCurveTo(-0.12, -0.2, -0.02, -0.36);
    ctx.quadraticCurveTo(0.02, -0.4, 0.06, -0.35);
    ctx.quadraticCurveTo(0.16, -0.18, 0.19, 0.04);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 0, 0.04, 0, -0.38, [
      [0, "#d98b52"],
      [1, "#f4b37d"],
    ]);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-0.09, 0.02);
    ctx.quadraticCurveTo(-0.06, -0.15, 0.01, -0.27);
    ctx.quadraticCurveTo(0.08, -0.15, 0.11, 0.02);
    ctx.closePath();
    ctx.fillStyle = "#ffc6cf";
    ctx.fill();
  }
  // Whiskers from beside the nose, curving gently outwards.
  const nose = pt(h, "noseBottom");
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, nose, side * 0.13, 0.03));
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(60, 40, 42, 0.78)";
    ctx.lineWidth = 0.011;
    for (const [dy, tilt] of [
      [-0.03, -0.08],
      [0.015, 0],
      [0.06, 0.08],
    ]) {
      ctx.beginPath();
      ctx.moveTo(0, dy);
      ctx.quadraticCurveTo(side * 0.2, dy + tilt * 0.5 - 0.02, side * 0.38, dy + tilt);
      ctx.stroke();
    }
  }
  animalNose(ctx, h, "#e98a9c", "#ffc2ce", 0.055);
}

function puppy(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, top, side * 0.43, 0.2));
    ctx.rotate(side * -0.18);
    ctx.save();
    softShadow(ctx, h, 0.3);
    ctx.beginPath();
    ctx.moveTo(-side * 0.06, -0.06);
    ctx.bezierCurveTo(side * 0.24, -0.1, side * 0.3, 0.32, side * 0.2, 0.62);
    ctx.bezierCurveTo(side * 0.14, 0.76, -side * 0.02, 0.74, -side * 0.04, 0.56);
    ctx.bezierCurveTo(-side * 0.08, 0.3, -side * 0.12, 0.08, -side * 0.06, -0.06);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 0, -0.06, side * 0.1, 0.7, [
      [0, "#a8703f"],
      [1, "#7a4a28"],
    ]);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(side * 0.1, 0.32, 0.05, 0.18, side * -0.1, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 220, 180, 0.18)";
    ctx.fill();
  }
  // Glossy puppy nose.
  const tip = pt(h, "noseTip");
  plane(ctx, h, tip);
  ctx.save();
  softShadow(ctx, h, 0.3);
  ctx.beginPath();
  ctx.moveTo(-0.1, -0.03);
  ctx.bezierCurveTo(-0.1, -0.1, 0.1, -0.1, 0.1, -0.03);
  ctx.bezierCurveTo(0.1, 0.04, 0.03, 0.08, 0, 0.08);
  ctx.bezierCurveTo(-0.03, 0.08, -0.1, 0.04, -0.1, -0.03);
  ctx.fillStyle = radial(ctx, -0.02, -0.04, 0.14, [
    [0, "#4a3a3c"],
    [1, "#1d1416"],
  ]);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(-0.035, -0.045, 0.03, 0.015, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
  ctx.fill();
}

function bear(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, top, side * 0.38, 0.1));
    ctx.save();
    softShadow(ctx, h);
    ctx.beginPath();
    ctx.arc(0, -0.08, 0.17, 0, Math.PI * 2);
    ctx.fillStyle = radial(ctx, -0.04, -0.13, 0.22, [
      [0, "#b07a4f"],
      [1, "#7f5233"],
    ]);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(side * 0.01, -0.07, 0.095, 0, Math.PI * 2);
    ctx.fillStyle = radial(ctx, 0, -0.07, 0.1, [
      [0, "#f2c9a5"],
      [1, "#d7a27b"],
    ]);
    ctx.fill();
  }
}

/** A small rounded-triangle nose with a highlight. */
function animalNose(ctx: Ctx, h: HeadFrame, base: string, light: string, r: number) {
  plane(ctx, h, along(h, pt(h, "noseTip"), 0, 0.01));
  ctx.beginPath();
  ctx.moveTo(-r, -r * 0.45);
  ctx.quadraticCurveTo(0, -r * 0.85, r, -r * 0.45);
  ctx.quadraticCurveTo(r * 0.7, r * 0.45, 0, r * 0.7);
  ctx.quadraticCurveTo(-r * 0.7, r * 0.45, -r, -r * 0.45);
  ctx.fillStyle = radial(ctx, 0, -r * 0.3, r * 1.2, [
    [0, light],
    [1, base],
  ]);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-r * 0.3, -r * 0.3, r * 0.25, r * 0.13, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
  ctx.fill();
}

// ------------------------------------------------------------------ headwear

function heartCrown(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  plane(ctx, h, along(h, top, 0, 0.1));
  const hearts = [
    [-0.5, 0.17, 0.065, "#f7a1b5"],
    [-0.36, 0.06, 0.08, "#ee5c7e"],
    [-0.19, -0.01, 0.09, "#f47f9a"],
    [0, -0.04, 0.12, "#e23655"],
    [0.19, -0.01, 0.09, "#f47f9a"],
    [0.36, 0.06, 0.08, "#ee5c7e"],
    [0.5, 0.17, 0.065, "#f7a1b5"],
  ] as const;
  // A thin vine tying them together.
  ctx.beginPath();
  ctx.moveTo(-0.52, 0.2);
  ctx.quadraticCurveTo(0, -0.12, 0.52, 0.2);
  ctx.strokeStyle = "#7fb56a";
  ctx.lineWidth = 0.018;
  ctx.stroke();
  for (const [u, v] of [
    [-0.28, 0.08],
    [0.28, 0.08],
    [-0.09, 0.0],
    [0.09, 0.0],
  ]) {
    ctx.beginPath();
    ctx.ellipse(u, v + 0.02, 0.04, 0.018, u > 0 ? 0.5 : -0.5, 0, Math.PI * 2);
    ctx.fillStyle = "#8cc47a";
    ctx.fill();
  }
  ctx.save();
  softShadow(ctx, h);
  for (const [u, v, r, color] of hearts) glossyHeart(ctx, u, v, r, color, "#ffd5de");
  ctx.restore();
}

function crownOutline(ctx: Ctx, w: number, base: number, tall: number) {
  ctx.beginPath();
  ctx.moveTo(-w / 2, base);
  ctx.lineTo(-w / 2 - 0.02, -tall * 0.55);
  ctx.lineTo(-w / 4, -tall * 0.22);
  ctx.lineTo(0, -tall);
  ctx.lineTo(w / 4, -tall * 0.22);
  ctx.lineTo(w / 2 + 0.02, -tall * 0.55);
  ctx.lineTo(w / 2, base);
  // The bottom edge sags a little: the band wraps round the head.
  ctx.quadraticCurveTo(0, base + 0.05, -w / 2, base);
  ctx.closePath();
}

/** Brushed gold across a cylinder: dark rims, a bright highlight left of centre. */
function goldAcross(ctx: Ctx, w: number) {
  return linear(ctx, -w / 2 - 0.03, 0, w / 2 + 0.03, 0, [
    [0, "#8a5a0c"],
    [0.16, "#d9a332"],
    [0.36, "#fff3b0"],
    [0.47, "#f5cf5a"],
    [0.78, "#cf9526"],
    [1, "#7d4f0a"],
  ]);
}

function crown(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  plane(ctx, h, along(h, top, 0, 0.08), 1.3);
  ctx.rotate(-0.06);
  const w = 0.5;
  const base = 0.06;
  const tall = 0.3;
  ctx.lineJoin = "round";

  // The far side of the crown, seen between the points: darker, slightly smaller.
  ctx.save();
  ctx.translate(0, -0.035);
  ctx.scale(0.86, 0.82);
  crownOutline(ctx, w, base, tall);
  ctx.fillStyle = linear(ctx, 0, -tall, 0, base, [
    [0, "#c48a1f"],
    [1, "#6f4508"],
  ]);
  ctx.fill();
  ctx.restore();

  // Front: cylindrical gold, lit from above, with a soft contact shadow.
  ctx.save();
  softShadow(ctx, h, 0.32);
  crownOutline(ctx, w, base, tall);
  ctx.fillStyle = goldAcross(ctx, w);
  ctx.fill();
  ctx.restore();
  crownOutline(ctx, w, base, tall);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = linear(ctx, 0, -tall, 0, base + 0.05, [
    [0, "rgba(255, 250, 220, 0.35)"],
    [0.5, "rgba(255, 255, 255, 0)"],
    [1, "rgba(90, 50, 0, 0.3)"],
  ]);
  ctx.fillRect(-w, -tall - 0.05, w * 2, tall + base + 0.12);
  // Faceted points: the right face of each spike turns away from the light.
  ctx.fillStyle = "rgba(110, 60, 0, 0.2)";
  for (const [tipU, tipV, footU] of [
    [-w / 2 - 0.02, -tall * 0.55, -w / 2 + 0.02],
    [0, -tall, w / 8],
    [w / 2 + 0.02, -tall * 0.55, w / 2],
  ]) {
    ctx.beginPath();
    ctx.moveTo(tipU, tipV);
    ctx.lineTo(footU + 0.06, 0);
    ctx.lineTo(footU - 0.01, 0);
    ctx.closePath();
    ctx.fill();
  }
  // Specular streak.
  ctx.strokeStyle = "rgba(255, 255, 240, 0.55)";
  ctx.lineWidth = 0.012;
  ctx.beginPath();
  ctx.moveTo(-0.08, base - 0.005);
  ctx.lineTo(-0.035, -tall * 0.62);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "rgba(120, 72, 6, 0.6)";
  ctx.lineWidth = 0.007;
  ctx.stroke();

  // Band: a curved strip with a bright upper lip and tiny beads.
  ctx.beginPath();
  ctx.moveTo(-w / 2, -0.005);
  ctx.quadraticCurveTo(0, 0.04, w / 2, -0.005);
  ctx.lineTo(w / 2, base);
  ctx.quadraticCurveTo(0, base + 0.05, -w / 2, base);
  ctx.closePath();
  ctx.fillStyle = goldAcross(ctx, w);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 248, 210, 0.45)";
  for (let i = 0; i <= 12; i++) {
    const u = -w / 2 + 0.02 + ((w - 0.04) * i) / 12;
    const sag = 0.035 * (1 - Math.pow((2 * u) / w, 2));
    ctx.beginPath();
    ctx.arc(u, -0.002 + sag, 0.006, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const [u, v] of [
    [-w / 2 - 0.02, -tall * 0.55],
    [0, -tall],
    [w / 2 + 0.02, -tall * 0.55],
  ]) {
    ctx.beginPath();
    ctx.arc(u, v - 0.02, 0.028, 0, Math.PI * 2);
    ctx.fillStyle = radial(ctx, u - 0.01, v - 0.03, 0.03, [
      [0, "#ffffff"],
      [0.6, "#f6ead8"],
      [1, "#d9c3a3"],
    ]);
    ctx.fill();
  }
  for (const [u, color] of [
    [-0.15, "#4f8de0"],
    [0, "#e0334f"],
    [0.15, "#43b07c"],
  ] as const) {
    const sag = 0.035 * (1 - Math.pow((2 * u) / w, 2));
    ctx.beginPath();
    ctx.ellipse(u, 0.025 + sag, 0.035, 0.028, 0, 0, Math.PI * 2);
    ctx.fillStyle = radial(ctx, u - 0.01, 0.015 + sag, 0.04, [
      [0, "#ffffff"],
      [0.35, color],
      [1, color],
    ]);
    ctx.fill();
    ctx.strokeStyle = "rgba(110, 66, 6, 0.55)";
    ctx.lineWidth = 0.006;
    ctx.stroke();
  }
}

function bow(ctx: Ctx, k: number) {
  const pink = "#f28aa8";
  // Tails.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0.02);
    ctx.quadraticCurveTo(side * 0.06, 0.12, side * 0.1, 0.22);
    ctx.lineTo(side * 0.05, 0.2);
    ctx.lineTo(side * 0.02, 0.23);
    ctx.quadraticCurveTo(side * 0.01, 0.1, 0, 0.02);
    ctx.fillStyle = "#e46f92";
    ctx.fill();
  }
  // Loops.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * 0.08, -0.13 * k, side * 0.22, -0.11 * k, side * 0.2, 0);
    ctx.bezierCurveTo(side * 0.22, 0.11 * k, side * 0.08, 0.12 * k, 0, 0);
    ctx.fillStyle = linear(ctx, 0, -0.12, 0, 0.12, [
      [0, "#ffc1d2"],
      [0.5, pink],
      [1, "#d95c83"],
    ]);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * 0.04, -0.03);
    ctx.quadraticCurveTo(side * 0.12, -0.08, side * 0.17, -0.03);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 0.012;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.04, 0.05, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#e46f92";
  ctx.fill();
}

function ribbons(ctx: Ctx, h: HeadFrame) {
  const top = crownPoint(h);
  for (const side of [-1, 1]) {
    plane(ctx, h, along(h, top, side * 0.4, 0.2), 0.9);
    ctx.rotate(side * 0.35);
    ctx.save();
    softShadow(ctx, h);
    bow(ctx, 1);
    ctx.restore();
  }
}

// ------------------------------------------------------------------ face

function eyeCentres(h: HeadFrame): { a: V2; b: V2; span: number } {
  const a = mid(pt(h, "eyeOuterA"), pt(h, "eyeInnerA"));
  const b = mid(pt(h, "eyeOuterB"), pt(h, "eyeInnerB"));
  return { a, b, span: Math.hypot(b[0] - a[0], b[1] - a[1]) / h.size };
}

function sunglasses(ctx: Ctx, h: HeadFrame) {
  const { a, b, span } = eyeCentres(h);
  const centre = mid(a, b);
  const k = Math.max(0.3, span) / 0.4; // eyes ~0.4 face widths apart
  plane(ctx, h, along(h, centre, 0, 0.01), k);
  const lens = (cx: number) => {
    ctx.beginPath();
    ctx.roundRect(cx - 0.15, -0.085, 0.3, 0.19, [0.05, 0.05, 0.09, 0.09]);
  };
  ctx.save();
  softShadow(ctx, h, 0.3);
  for (const cx of [-0.2, 0.2]) {
    lens(cx);
    ctx.fillStyle = linear(ctx, 0, -0.09, 0, 0.1, [
      [0, "rgba(28, 18, 24, 0.96)"],
      [1, "rgba(92, 52, 68, 0.9)"],
    ]);
    ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = "#1b1216";
  ctx.lineWidth = 0.022;
  for (const cx of [-0.2, 0.2]) {
    lens(cx);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-0.05, -0.04);
  ctx.quadraticCurveTo(0, -0.07, 0.05, -0.04);
  ctx.stroke();
  // Temples (arms) towards the ears.
  ctx.beginPath();
  ctx.moveTo(-0.35, -0.06);
  ctx.lineTo(-0.47, -0.05);
  ctx.moveTo(0.35, -0.06);
  ctx.lineTo(0.47, -0.05);
  ctx.stroke();
  // Glints.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 0.014;
  ctx.lineCap = "round";
  for (const cx of [-0.2, 0.2]) {
    ctx.beginPath();
    ctx.moveTo(cx - 0.09, -0.04);
    ctx.lineTo(cx - 0.04, -0.065);
    ctx.stroke();
  }
}

function roundGlasses(ctx: Ctx, h: HeadFrame) {
  const { a, b, span } = eyeCentres(h);
  const centre = mid(a, b);
  const k = Math.max(0.3, span) / 0.4;
  plane(ctx, h, along(h, centre, 0, 0.005), k);
  for (const cx of [-0.2, 0.2]) {
    ctx.beginPath();
    ctx.arc(cx, 0, 0.13, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(210, 230, 255, 0.12)";
    ctx.fill();
  }
  ctx.save();
  softShadow(ctx, h, 0.2);
  ctx.strokeStyle = linear(ctx, 0, -0.13, 0, 0.13, [
    [0, "#f6d58a"],
    [1, "#b8862e"],
  ]);
  ctx.lineWidth = 0.018;
  for (const cx of [-0.2, 0.2]) {
    ctx.beginPath();
    ctx.arc(cx, 0, 0.13, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-0.07, -0.02);
  ctx.quadraticCurveTo(0, -0.06, 0.07, -0.02);
  ctx.moveTo(-0.33, -0.02);
  ctx.lineTo(-0.46, -0.03);
  ctx.moveTo(0.33, -0.02);
  ctx.lineTo(0.46, -0.03);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = 0.012;
  ctx.lineCap = "round";
  for (const cx of [-0.2, 0.2]) {
    ctx.beginPath();
    ctx.arc(cx, 0, 0.1, -2.6, -2.0);
    ctx.stroke();
  }
}

function moustache(ctx: Ctx, h: HeadFrame) {
  const anchor = mid(pt(h, "philtrum"), pt(h, "lipTop"));
  plane(ctx, h, along(h, anchor, 0, -0.012));
  ctx.save();
  softShadow(ctx, h, 0.28);
  ctx.beginPath();
  for (const side of [1, -1]) {
    // One half: from the centre over the lip to an upturned curl, and back.
    ctx.moveTo(0, -0.035);
    ctx.bezierCurveTo(side * 0.06, -0.075, side * 0.16, -0.065, side * 0.22, -0.015);
    ctx.bezierCurveTo(side * 0.27, 0.025, side * 0.31, 0.005, side * 0.33, -0.05);
    ctx.bezierCurveTo(side * 0.35, 0.03, side * 0.27, 0.08, side * 0.2, 0.05);
    ctx.bezierCurveTo(side * 0.13, 0.03, side * 0.06, 0.045, 0, 0.025);
    ctx.closePath();
  }
  ctx.fillStyle = linear(ctx, 0, -0.07, 0, 0.06, [
    [0, "#5a3a2a"],
    [1, "#2e1d15"],
  ]);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 230, 210, 0.22)";
  ctx.lineWidth = 0.008;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 0.04, -0.035);
    ctx.quadraticCurveTo(side * 0.12, -0.05, side * 0.19, -0.02);
    ctx.stroke();
  }
}

function blush(ctx: Ctx, h: HeadFrame) {
  for (const name of ["cheekA", "cheekB"] as const) {
    plane(ctx, h, along(h, pt(h, name), 0, -0.02));
    ctx.scale(1.35, 1);
    ctx.beginPath();
    ctx.arc(0, 0, 0.13, 0, Math.PI * 2);
    ctx.fillStyle = radial(ctx, 0, 0, 0.13, [
      [0, "rgba(255, 92, 132, 0.62)"],
      [0.55, "rgba(255, 110, 145, 0.32)"],
      [1, "rgba(255, 130, 160, 0)"],
    ]);
    ctx.fill();
  }
}

// ------------------------------------------------------------------ ambient

/** Deterministic pseudo-random in [0, 1) for particle i, channel c. */
const hash = (i: number, c: number) => {
  const x = Math.sin(i * 127.1 + c * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const HEART_COLORS: [string, string][] = [
  ["#ef4d6f", "#ffc0cd"],
  ["#f7869f", "#ffe0e7"],
  ["#d92b4b", "#ff9aae"],
];

function hearts(ctx: Ctx, h: HeadFrame, t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const s = h.size;
  const c = along(h, pt(h, "noseBottom"), 0, -0.1);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const period = 4.2 + hash(i, 1) * 2.4;
    const phase = (t / period + hash(i, 2)) % 1;
    const side = i % 2 === 0 ? -1 : 1;
    const x = c[0] + side * s * (0.62 + hash(i, 3) * 0.45) + Math.sin((t + i) * 1.7) * s * 0.05;
    const y = c[1] + s * (0.75 - phase * 1.9);
    const alpha = Math.min(1, phase * 5, (1 - phase) * 3);
    const r = s * (0.075 + hash(i, 4) * 0.07) * (0.8 + 0.2 * Math.sin(phase * Math.PI));
    const [base, light] = HEART_COLORS[i % HEART_COLORS.length];
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 1.3 + i) * 0.25);
    softShadow(ctx, h, 0.18);
    glossyHeart(ctx, 0, 0, r, base, light);
    ctx.restore();
  }
}

function sparkle(ctx: Ctx, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0);
  ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
  ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0);
  ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r);
  ctx.closePath();
}

function sparkles(ctx: Ctx, h: HeadFrame, t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const s = h.size;
  const c = along(h, pt(h, "noseTip"), 0, -0.15);
  for (let i = 0; i < 20; i++) {
    const period = 1.6 + hash(i, 5) * 1.6;
    const phase = (t / period + hash(i, 6)) % 1;
    const twinkle = Math.pow(Math.sin(phase * Math.PI), 2);
    if (twinkle < 0.02) continue;
    // Spread on a ring around the head, avoiding the face itself.
    const angle = hash(i, 7) * Math.PI * 2 + Math.floor(t / period + hash(i, 6)) * 2.4;
    const ring = 0.72 + hash(i, 8) * 0.5;
    const x = c[0] + Math.cos(angle) * s * ring;
    const y = c[1] + Math.sin(angle) * s * ring * 1.15;
    const r = s * (0.05 + hash(i, 9) * 0.07) * twinkle;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(phase * 0.6);
    ctx.globalAlpha *= twinkle;
    ctx.shadowColor = "rgba(255, 214, 120, 1)";
    ctx.shadowBlur = r * 2.2;
    sparkle(ctx, r);
    ctx.fillStyle = i % 3 === 0 ? "#fff4c4" : "#ffffff";
    ctx.fill();
    ctx.restore();
  }
}

// ------------------------------------------------------------------ entry

/** Back to front: face paint, face accessories, headwear, then ambient effects. */
const DRAW_ORDER: OverlayId[] = [
  "blush",
  "moustache",
  "cat",
  "bunny",
  "puppy",
  "bear",
  "round-glasses",
  "sunglasses",
  "heart-crown",
  "crown",
  "ribbons",
  "hearts",
  "sparkles",
];

const DRAW: Record<OverlayId, (ctx: Ctx, h: HeadFrame, t: number) => void> = {
  bunny,
  cat,
  puppy,
  bear,
  hearts,
  "heart-crown": heartCrown,
  blush,
  sparkles,
  ribbons,
  sunglasses,
  "round-glasses": roundGlasses,
  moustache,
  crown,
};

/**
 * Draw `items` for the face in `h` onto `ctx` (overlay pixels). `alpha` fades
 * everything during tracking loss. `t` is time in seconds (animations).
 */
export function drawOverlays(ctx: Ctx, h: HeadFrame, items: readonly OverlayId[], t: number): void {
  for (const id of DRAW_ORDER) {
    if (!items.includes(id)) continue;
    ctx.save();
    // Turned far away, face-plane drawings would collapse; fade them out.
    if (id !== "hearts" && id !== "sparkles") ctx.globalAlpha *= Math.min(1, h.facing * 2.5);
    DRAW[id](ctx, h, t);
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * How far 2D overlays may reach from the face anchor, in face widths
 * (left, top, right, bottom), so the overlay canvas can hug them.
 */
export function overlayExtent(items: readonly OverlayId[]): [number, number, number, number] {
  let left = 0.75;
  let top = 1.0;
  let right = 0.75;
  let bottom = 1.0;
  for (const id of items) {
    if (id === "bunny") top = Math.max(top, 2.05);
    else if (id === "cat" || id === "bear" || id === "crown" || id === "heart-crown" || id === "ribbons") top = Math.max(top, 1.55);
    if (id === "puppy") {
      top = Math.max(top, 1.3);
      left = right = Math.max(left, 1.0);
    }
    if (id === "hearts" || id === "sparkles") {
      left = right = Math.max(left, 1.45);
      top = Math.max(top, 1.6);
      bottom = Math.max(bottom, 1.15);
    }
  }
  return [left, top, right, bottom];
}

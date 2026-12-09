import { createCanvas, get2d, mulberry32, resolveFontFamily } from "@/lib/canvas";
import { heartPath } from "@/lib/strip/shapes";
import type { ParticipantFeed, ParticipantLayer } from "./feeds";

const ROSE = "rgba(239, 184, 192, 0.95)";

function silhouette(ctx: CanvasRenderingContext2D, cx: number, top: number, h: number) {
  ctx.fillStyle = ROSE;
  ctx.beginPath();
  ctx.arc(cx, top + h * 0.2, h * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, top + h * 0.72, h * 0.3, h * 0.36, 0, Math.PI, 0);
  ctx.lineTo(cx + h * 0.3, top + h);
  ctx.lineTo(cx - h * 0.3, top + h);
  ctx.closePath();
  ctx.fill();
}

export interface PlaceholderText {
  title: string;
  subtitle: string;
}

function labels(
  ctx: CanvasRenderingContext2D,
  text: PlaceholderText,
  cx: number,
  y: number,
  size: number,
  dark: boolean,
) {
  const hand = resolveFontFamily("--font-caveat", "cursive");
  const sans = resolveFontFamily("--font-dm-sans", "sans-serif");
  ctx.textAlign = "center";
  ctx.fillStyle = dark ? "#9e1a2d" : "#fffdf9";
  ctx.font = `700 ${Math.round(size)}px ${hand}`;
  ctx.fillText(text.title, cx, y);
  ctx.fillStyle = dark ? "rgba(58, 34, 40, 0.6)" : "rgba(255, 253, 249, 0.85)";
  ctx.font = `600 ${Math.round(size * 0.36)}px ${sans}`;
  ctx.fillText(text.subtitle.toUpperCase(), cx, y + size * 0.55);
}

/** Opaque blush panel with silhouette: used with "original" backgrounds. */
function paintFrame(canvas: HTMLCanvasElement, text: PlaceholderText) {
  const { width: w, height: h } = canvas;
  const ctx = get2d(canvas);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#f8dfe2");
  bg.addColorStop(1, "#f3e6d3");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const rand = mulberry32(7);
  ctx.fillStyle = "rgba(227, 144, 157, 0.35)";
  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.translate(rand() * w, rand() * h);
    ctx.rotate((rand() - 0.5) * 0.8);
    heartPath(ctx, h * (0.03 + rand() * 0.04));
    ctx.fill();
    ctx.restore();
  }
  silhouette(ctx, w / 2, h * 0.3, h * 0.7);
  labels(ctx, text, w / 2, h * 0.17, h * 0.085, true);
}

/** Transparent cutout silhouette: sits on shared backgrounds like a person. */
function paintCutout(canvas: HTMLCanvasElement, text: PlaceholderText) {
  const { width: w, height: h } = canvas;
  const ctx = get2d(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.shadowColor = "rgba(58, 34, 40, 0.25)";
  ctx.shadowBlur = h * 0.03;
  silhouette(ctx, w / 2, h * 0.3, h * 0.7);
  ctx.restore();

  // Label on a soft pill so it's readable on any background.
  const pillW = w * 0.5;
  const pillH = h * 0.16;
  const px = w / 2 - pillW / 2;
  const py = h * 0.08;
  ctx.fillStyle = "rgba(158, 26, 45, 0.82)";
  ctx.beginPath();
  ctx.roundRect(px, py, pillW, pillH, pillH / 2);
  ctx.fill();
  labels(ctx, text, w / 2, py + pillH * 0.5, h * 0.068, false);
}

/**
 * A clearly labelled stand-in for a participant who isn't on camera: the
 * partner before they join, or anyone whose camera is off. Live preview only:
 * photos leave the slot empty. Rendered lazily once fonts are ready.
 */
export class PlaceholderFeed implements ParticipantFeed {
  private frame: HTMLCanvasElement | null = null;
  private cutout: HTMLCanvasElement | null = null;

  constructor(private text: PlaceholderText) {}

  /** Change the label; repaints only if it actually changed. */
  setText(text: PlaceholderText): void {
    if (text.title === this.text.title && text.subtitle === this.text.subtitle) return;
    this.text = text;
    this.repaint();
  }

  update(): void {
    if (this.frame) return;
    this.frame = createCanvas(600, 800);
    this.cutout = createCanvas(960, 720); // 4:3, like a typical webcam frame
    paintFrame(this.frame, this.text);
    paintCutout(this.cutout, this.text);
  }

  /** Re-render text (e.g. once web fonts finish loading). */
  repaint(): void {
    if (this.frame && this.cutout) {
      get2d(this.cutout).clearRect(0, 0, this.cutout.width, this.cutout.height);
      paintFrame(this.frame, this.text);
      paintCutout(this.cutout, this.text);
    }
  }

  layer(): ParticipantLayer | null {
    return this.frame ? { frame: this.frame, cutout: this.cutout, placeholder: true } : null;
  }

  dispose(): void {
    this.frame = this.cutout = null;
  }
}

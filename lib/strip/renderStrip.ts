import { type CanvasFonts, get2d, roundedRectPath } from "@/lib/canvas";
import { SHOT_HEIGHT, SHOT_WIDTH } from "@/lib/booth/config";
import { drawShape } from "./shapes";
import { getStickerPack } from "./stickers";
import { type FrameTheme, getTheme } from "./themes";

export interface StripDesign {
  themeId: string;
  filterId: string;
  stickerPackId: string;
  caption: string;
  showDate: boolean;
  /** Pre-formatted, e.g. "2026.12.09". Passed in so rendering stays pure. */
  dateLabel: string;
}

/** Export geometry: a 1200 × 3426 px vertical four-cut strip. */
export const STRIP = (() => {
  const width = 1200;
  const padX = 60;
  const padTop = 70;
  const frameW = width - padX * 2;
  const frameH = Math.round((frameW * SHOT_HEIGHT) / SHOT_WIDTH);
  const gap = 32;
  const footerH = 380;
  const frames = 4;
  const footerTop = padTop + frames * frameH + (frames - 1) * gap;
  return { width, padX, padTop, frameW, frameH, gap, footerH, footerTop, height: footerTop + footerH };
})();

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function frameRect(index: number): Rect {
  return {
    x: STRIP.padX,
    y: STRIP.padTop + index * (STRIP.frameH + STRIP.gap),
    w: STRIP.frameW,
    h: STRIP.frameH,
  };
}

const footerRect: Rect = { x: 0, y: STRIP.footerTop, w: STRIP.width, h: STRIP.footerH };

function drawBackground(ctx: CanvasRenderingContext2D, theme: FrameTheme) {
  const { width, height } = STRIP;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);
  const color = theme.patternColor ?? "rgba(255,255,255,0.5)";

  if (theme.pattern === "dots") {
    ctx.fillStyle = color;
    const step = 46;
    for (let row = 0, y = step / 2; y < height; row++, y += step) {
      for (let x = row % 2 ? step : step / 2; x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (theme.pattern === "gingham") {
    ctx.fillStyle = color;
    const step = 64;
    const band = 32;
    for (let x = 0; x < width; x += step) ctx.fillRect(x, 0, band, height);
    for (let y = 0; y < height; y += step) ctx.fillRect(0, y, width, band);
  } else if (theme.pattern === "sprockets") {
    ctx.fillStyle = color;
    const holeW = 22;
    const holeH = 30;
    const spacing = 64;
    for (let y = 24; y < height - holeH; y += spacing) {
      for (const x of [19, width - 19 - holeW]) {
        roundedRectPath(ctx, x, y, holeW, holeH, 5);
        ctx.fill();
      }
    }
  }
}

function drawFrames(ctx: CanvasRenderingContext2D, shots: HTMLCanvasElement[], theme: FrameTheme) {
  for (let i = 0; i < 4; i++) {
    const r = frameRect(i);
    ctx.save();
    // A whisper of shadow lifts each photo off the paper.
    ctx.shadowColor = "rgba(58, 34, 40, 0.16)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    roundedRectPath(ctx, r.x, r.y, r.w, r.h, 6);
    ctx.fillStyle = theme.pattern === "sprockets" ? "#000" : "#f3e6d3";
    ctx.fill();
    ctx.restore();

    const shot = shots[i];
    if (shot) {
      ctx.save();
      roundedRectPath(ctx, r.x, r.y, r.w, r.h, 6);
      ctx.clip();
      ctx.drawImage(shot, r.x, r.y, r.w, r.h);
      ctx.restore();
    }
  }
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, px: number) {
  // Supported in Chromium, Firefox and Safari 17+; harmless elsewhere.
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
  }
}

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  family: string,
  maxSize: number,
  maxWidth: number,
) {
  let size = maxSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > 28 && ctx.measureText(text).width > maxWidth) {
    size -= 4;
    ctx.font = `${weight} ${size}px ${family}`;
  }
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  design: StripDesign,
  theme: FrameTheme,
  fonts: CanvasFonts,
) {
  const cx = STRIP.width / 2;
  const top = STRIP.footerTop;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  const caption = design.caption.trim();
  if (caption) {
    ctx.fillStyle = theme.ink;
    setLetterSpacing(ctx, 0);
    fitFont(ctx, caption, "700", fonts.hand, 104, STRIP.width - 200);
    ctx.fillText(caption, cx, top + 150);
  }

  if (design.showDate) {
    ctx.fillStyle = theme.ink;
    ctx.globalAlpha = 0.75;
    ctx.font = `500 30px ${fonts.sans}`;
    setLetterSpacing(ctx, 6);
    ctx.fillText(design.dateLabel, cx, top + (caption ? 222 : 170));
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = theme.accent;
  ctx.font = `italic 400 34px ${fonts.display}`;
  setLetterSpacing(ctx, 1);
  ctx.fillText("our little booth", cx, top + 310);
  setLetterSpacing(ctx, 0);
}

function drawStickers(ctx: CanvasRenderingContext2D, packId: string) {
  for (const s of getStickerPack(packId).stickers) {
    const r = s.region === "footer" ? footerRect : frameRect(s.region);
    drawShape(ctx, s.shape, r.x + r.w * s.ax, r.y + r.h * s.ay, s.size * STRIP.width, s.rotation, s.color);
  }
}

/**
 * Paint the full-resolution strip into `canvas`. `shots` should already have
 * the chosen photo filter applied (see `applyFilter`), so that expensive step
 * is cached separately from cheap changes like captions and colours.
 */
export function renderStrip(
  canvas: HTMLCanvasElement,
  shots: HTMLCanvasElement[],
  design: StripDesign,
  fonts: CanvasFonts,
): void {
  canvas.width = STRIP.width;
  canvas.height = STRIP.height;
  const ctx = get2d(canvas);
  const theme = getTheme(design.themeId);
  drawBackground(ctx, theme);
  drawFrames(ctx, shots, theme);
  drawFooter(ctx, design, theme, fonts);
  drawStickers(ctx, design.stickerPackId);
}

/** "2026.12.09" — the date style printed on Korean photo strips. */
export function formatStripDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/** Encode the canvas as PNG and trigger a download. Purely local. */
export async function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode the photostrip as PNG.");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before releasing memory.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

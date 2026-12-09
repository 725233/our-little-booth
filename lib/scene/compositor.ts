import { SHOT_HEIGHT, SHOT_WIDTH } from "../booth/config.ts";
import { createCanvas, get2d } from "../canvas.ts";
import type { Slot, SlotLayout } from "@/lib/room/room-state";
import { type BackgroundSelection, presetCanvas } from "./backgrounds.ts";
import type { ParticipantLayer, Rect } from "./feeds.ts";
import { drawPlacedOverlay } from "./overlay.ts";

/** The scene is rendered at photo resolution, so a capture is a plain copy. */
export const SCENE_WIDTH = SHOT_WIDTH;
export const SCENE_HEIGHT = SHOT_HEIGHT;

/** Where each participant stands by default (fraction of scene width). */
const SLOT_CENTER: Record<Slot, number> = { left: 0.3, right: 0.7 };

export interface SceneParticipant {
  slot: Slot;
  layer: ParticipantLayer | null;
  layout: SlotLayout;
}

const wholeCanvas = (c: HTMLCanvasElement): Rect => ({ x: 0, y: 0, width: c.width, height: c.height });

/**
 * A cut-out participant on the shared background. The camera frame's height
 * equals the scene height at scale 1, so people keep their natural size and
 * framing; width follows the source aspect ratio (never stretched). Anchored
 * at the bottom edge, like sitting on the booth bench. Headroom around the
 * camera image (captured layers) and live AR overlays may reach past the
 * camera frame; only the photo's own edges clip them.
 */
function drawCutout(ctx: CanvasRenderingContext2D, layer: ParticipantLayer, cutout: HTMLCanvasElement, slot: Slot, layout: SlotLayout) {
  const content = layer.content ?? wholeCanvas(cutout);
  const h = SCENE_HEIGHT * layout.scale;
  const k = h / content.height;
  const left = SCENE_WIDTH * (SLOT_CENTER[slot] + layout.x) - (content.width * k) / 2;
  const top = SCENE_HEIGHT * (1 + layout.y) - h;
  const ox = left - content.x * k;
  const oy = top - content.y * k;
  ctx.drawImage(cutout, ox, oy, cutout.width * k, cutout.height * k);
  if (layer.overlay) drawPlacedOverlay(ctx, layer.overlay, ox, oy, k);
}

/**
 * Original-camera mode: each person fills their half (object-fit: cover),
 * with layout acting as pan and zoom inside that half.
 */
function drawHalf(ctx: CanvasRenderingContext2D, layer: ParticipantLayer, slot: Slot, layout: SlotLayout) {
  const { frame } = layer;
  const content = layer.content ?? wholeCanvas(frame);
  const rw = SCENE_WIDTH / 2;
  const rh = SCENE_HEIGHT;
  const rx = slot === "left" ? 0 : rw;
  const zoom = Math.max(1, layout.scale);
  const s = Math.max(rw / content.width, rh / content.height) * zoom;
  const dw = content.width * s;
  const dh = content.height * s;
  // Clamp panning so the half is always fully covered.
  const dx = Math.min(rx, Math.max(rx + rw - dw, rx + (rw - dw) / 2 + layout.x * SCENE_WIDTH));
  const dy = Math.min(0, Math.max(rh - dh, (rh - dh) / 2 + layout.y * SCENE_HEIGHT));
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, 0, rw, rh);
  ctx.clip();
  ctx.drawImage(frame, content.x, content.y, content.width, content.height, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Render one frame of the booth. `background` null means "original camera
 * backgrounds". If a participant has no cutout yet (model loading or
 * unavailable) they fall back to their half, so nobody ever disappears.
 * Placeholders are drawn first, so they never cover a real person (or the
 * costume reaching over from their side).
 */
export function composeScene(
  ctx: CanvasRenderingContext2D,
  background: HTMLCanvasElement | null,
  participants: SceneParticipant[],
): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  if (background) {
    ctx.drawImage(background, 0, 0, SCENE_WIDTH, SCENE_HEIGHT);
  } else {
    ctx.fillStyle = "#1f1719";
    ctx.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
  }

  for (const pass of [true, false]) {
    for (const p of participants) {
      if (!p.layer || Boolean(p.layer.placeholder) !== pass) continue;
      if (background && p.layer.cutout) drawCutout(ctx, p.layer, p.layer.cutout, p.slot, p.layout);
      else drawHalf(ctx, p.layer, p.slot, p.layout);
    }
  }
}

/** The canvas to paint behind people, or null for original camera backgrounds. */
export function resolveBackground(
  selection: BackgroundSelection,
  custom: ReadonlyMap<string, HTMLCanvasElement>,
): HTMLCanvasElement | null {
  switch (selection.kind) {
    case "original":
      return null;
    case "preset":
      return presetCanvas(selection.id, SCENE_WIDTH, SCENE_HEIGHT);
    case "custom":
      // A custom image we don't have locally (e.g. not yet received) → cream.
      return custom.get(selection.assetId) ?? presetCanvas("cream", SCENE_WIDTH, SCENE_HEIGHT);
  }
}

/** A participant's layer frozen at capture time (independent copy). */
export interface CapturedLayer {
  canvas: HTMLCanvasElement;
  /** True if the background was removed (transparent pixels). */
  cutout: boolean;
  /** Where the camera image sits in `canvas` (headroom for AR effects). */
  content?: Rect;
}

export function toParticipantLayer(captured: CapturedLayer): ParticipantLayer {
  return {
    frame: captured.canvas,
    cutout: captured.cutout ? captured.canvas : null,
    ...(captured.content ? { content: captured.content } : {}),
  };
}

function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = createCanvas(source.width, source.height);
  get2d(copy).drawImage(source, 0, 0);
  return copy;
}

/**
 * Freeze a live layer for a photo, as an independent copy. Placeholders are
 * never captured (the slot stays empty). With a background, the cutout and
 * its AR overlay are flattened onto one canvas with headroom, so a costume
 * reaching past the camera frame isn't clipped in the photo either.
 */
export function captureParticipant(layer: ParticipantLayer | null, withBackground: boolean): CapturedLayer | null {
  if (!layer || layer.placeholder) return null;
  const { cutout, overlay } = layer;
  if (!withBackground || !cutout) return { canvas: copyCanvas(layer.frame), cutout: false };
  if (!overlay) return { canvas: copyCanvas(cutout), cutout: true };
  // Live layers may start above the image (framing assistance, y < 0).
  const fit = layer.content ? Math.max(0, -layer.content.y) : 0;
  const x0 = Math.floor(Math.min(0, overlay.x));
  const y0 = Math.floor(Math.min(0, overlay.y, -fit));
  const x1 = Math.ceil(Math.max(cutout.width, overlay.x + overlay.width));
  const y1 = Math.ceil(Math.max(cutout.height, overlay.y + overlay.height));
  const canvas = createCanvas(x1 - x0, y1 - y0);
  const ctx = get2d(canvas);
  ctx.drawImage(cutout, -x0, -y0);
  drawPlacedOverlay(ctx, overlay, -x0, -y0, 1);
  const top = Math.max(0, -y0 - fit);
  return { canvas, cutout: true, content: { x: -x0, y: top, width: cutout.width, height: cutout.height - y0 - top } };
}

/**
 * Validate a content rect received from the other device: it must lie inside
 * the decoded image. Anything else is ignored (the whole image is used).
 */
export function sanitizeContent(value: unknown, canvas: { width: number; height: number }): Rect | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { x, y, width, height } = value as Record<string, unknown>;
  const nums = [x, y, width, height];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return undefined;
  const r = { x: x as number, y: y as number, width: width as number, height: height as number };
  if (r.x < 0 || r.y < 0 || r.width < 1 || r.height < 1) return undefined;
  if (r.x + r.width > canvas.width || r.y + r.height > canvas.height) return undefined;
  return r;
}

/** Compose a brand-new photo from frozen inputs (used for canonical shots). */
export function composeShot(
  background: HTMLCanvasElement | null,
  participants: { slot: Slot; layer: CapturedLayer | null; layout: SlotLayout }[],
): HTMLCanvasElement {
  const shot = createCanvas(SCENE_WIDTH, SCENE_HEIGHT);
  composeScene(
    get2d(shot),
    background,
    participants.map((p) => ({ slot: p.slot, layout: p.layout, layer: p.layer ? toParticipantLayer(p.layer) : null })),
  );
  return shot;
}

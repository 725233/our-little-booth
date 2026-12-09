import { SHOT_HEIGHT, SHOT_WIDTH } from "@/lib/booth/config";
import { createCanvas, get2d } from "@/lib/canvas";
import type { Slot, SlotLayout } from "@/lib/room/room-state";
import { type BackgroundSelection, presetCanvas } from "./backgrounds";
import type { ParticipantLayer } from "./feeds";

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

/**
 * A cut-out participant on the shared background. The camera frame's height
 * equals the scene height at scale 1, so people keep their natural size and
 * framing; width follows the source aspect ratio (never stretched). Anchored
 * at the bottom edge, like sitting on the booth bench.
 */
function drawCutout(ctx: CanvasRenderingContext2D, cutout: HTMLCanvasElement, slot: Slot, layout: SlotLayout) {
  const h = SCENE_HEIGHT * layout.scale;
  const w = (h * cutout.width) / cutout.height;
  const cx = SCENE_WIDTH * (SLOT_CENTER[slot] + layout.x);
  const bottom = SCENE_HEIGHT * (1 + layout.y);
  ctx.drawImage(cutout, cx - w / 2, bottom - h, w, h);
}

/**
 * Original-camera mode: each person fills their half (object-fit: cover),
 * with layout acting as pan and zoom inside that half.
 */
function drawHalf(ctx: CanvasRenderingContext2D, frame: HTMLCanvasElement, slot: Slot, layout: SlotLayout) {
  const rw = SCENE_WIDTH / 2;
  const rh = SCENE_HEIGHT;
  const rx = slot === "left" ? 0 : rw;
  const zoom = Math.max(1, layout.scale);
  const s = Math.max(rw / frame.width, rh / frame.height) * zoom;
  const dw = frame.width * s;
  const dh = frame.height * s;
  // Clamp panning so the half is always fully covered.
  const dx = Math.min(rx, Math.max(rx + rw - dw, rx + (rw - dw) / 2 + layout.x * SCENE_WIDTH));
  const dy = Math.min(0, Math.max(rh - dh, (rh - dh) / 2 + layout.y * SCENE_HEIGHT));
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, 0, rw, rh);
  ctx.clip();
  ctx.drawImage(frame, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Render one frame of the booth. `background` null means "original camera
 * backgrounds". If a participant has no cutout yet (model loading or
 * unavailable) they fall back to their half, so nobody ever disappears.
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

  for (const p of participants) {
    if (!p.layer) continue;
    if (background && p.layer.cutout) drawCutout(ctx, p.layer.cutout, p.slot, p.layout);
    else drawHalf(ctx, p.layer.frame, p.slot, p.layout);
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
}

export function toParticipantLayer(captured: CapturedLayer): ParticipantLayer {
  return { frame: captured.canvas, cutout: captured.cutout ? captured.canvas : null };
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

/** Freeze the current scene as a photo. In memory only; never uploaded. */
export function snapshotScene(scene: HTMLCanvasElement): HTMLCanvasElement {
  const shot = createCanvas(SCENE_WIDTH, SCENE_HEIGHT);
  get2d(shot).drawImage(scene, 0, 0, SCENE_WIDTH, SCENE_HEIGHT);
  return shot;
}

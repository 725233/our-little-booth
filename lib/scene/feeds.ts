import type { EffectSelection } from "@/lib/effects/catalog";
import type { EffectsRuntime } from "@/lib/effects/runtime";
import type { PersonSegmenter } from "@/lib/segmentation/person-segmenter";
import type { QualityLevel } from "./quality.ts";

/** A rectangle in canvas pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An AR overlay placed relative to the camera image (may extend past it). */
export interface PlacedOverlay extends Rect {
  canvas: HTMLCanvasElement;
  alpha: number;
}

/**
 * One participant's latest picture, ready for compositing.
 * - `frame`: the full, opaque camera image (used for "original" backgrounds
 *   and as a fallback when segmentation is unavailable), effect included.
 * - `cutout`: the same image with the background removed (transparent), or
 *   null if no mask is available yet.
 * - `overlay`: the AR effect to draw over the cutout. Kept separate so it can
 *   reach past the camera frame's edges instead of being clipped by them.
 * - `content`: where the camera image sits inside `frame`/`cutout` when they
 *   carry headroom (captured layers); defaults to the whole canvas.
 * - `placeholder`: a stand-in, not a real person: drawn underneath people and
 *   never included in photos.
 */
export interface ParticipantLayer {
  frame: HTMLCanvasElement;
  cutout: HTMLCanvasElement | null;
  overlay?: PlacedOverlay | null;
  content?: Rect;
  placeholder?: boolean;
}

export interface FeedUpdateOptions {
  /** Pass a segmenter to remove the background; null to skip segmentation. */
  segmenter: PersonSegmenter | null;
  /** Flip horizontally (selfie view). */
  mirror: boolean;
  /** This participant's AR effects, colour and beauty settings (Phase 4). */
  effect?: EffectSelection | null;
  /** Loaded effect engines; null while loading or if unavailable here. */
  effects?: EffectsRuntime | null;
  /** Scene quality level from the governor (0 = full); see lib/scene/quality.ts. */
  quality?: QualityLevel;
}

/**
 * Anything that can supply a participant: the local webcam, a remote WebRTC
 * stream (Phase 2), or the placeholder. The compositor only sees this.
 */
export interface ParticipantFeed {
  update(options: FeedUpdateOptions): void;
  layer(): ParticipantLayer | null;
  /** Optional: redraw static content once web fonts have loaded. */
  repaint?(): void;
  dispose(): void;
}

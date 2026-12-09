import type { PersonSegmenter } from "@/lib/segmentation/person-segmenter";

/**
 * One participant's latest picture, ready for compositing.
 * - `frame`: the full, opaque camera image (used for "original" backgrounds
 *   and as a fallback when segmentation is unavailable).
 * - `cutout`: the same image with the background removed (transparent), or
 *   null if no mask is available yet.
 */
export interface ParticipantLayer {
  frame: HTMLCanvasElement;
  cutout: HTMLCanvasElement | null;
}

export interface FeedUpdateOptions {
  /** Pass a segmenter to remove the background; null to skip segmentation. */
  segmenter: PersonSegmenter | null;
  /** Flip horizontally (selfie view). */
  mirror: boolean;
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

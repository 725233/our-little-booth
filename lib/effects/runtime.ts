import type { EffectSelection, LookId } from "./catalog.ts";
import type { FacePose, Landmark } from "./face-pose.ts";

/**
 * Contracts between the per-feed effect code and the lazily loaded engines.
 * Type-only, so feeds (and tests) never pull in Three.js or MediaPipe.
 */

export interface TrackResult {
  /** Landmarks of the most prominent face, or null if no face was found. */
  landmarks: readonly Landmark[] | null;
  /** Facial transformation matrix (4×4, column major), when available. */
  matrix: ArrayLike<number> | null;
}

export interface FaceTrackerLike {
  /** Synchronous; returns null if inference failed for this frame. */
  detect(input: HTMLCanvasElement, timestampMs: number): TrackResult | null;
  close(): void;
}

/**
 * A rendered look. It lives in `source` at (sx, sy, sw, sh) and belongs at
 * (x, y, width, height) in frame pixels. That rect hugs the character, so it
 * may extend past the frame edges (headroom) and is usually much smaller
 * than the frame (less GPU work).
 */
export interface RenderedRegion {
  source: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderOptions {
  /** Size of the camera frame the pose is measured in. */
  frameWidth: number;
  frameHeight: number;
  /** Output pixels per frame pixel (adaptive quality). */
  scale: number;
  /** Wait for the GPU to finish so the measured time includes GPU work. */
  sync?: boolean;
}

export interface SecondaryMotion {
  roll: number;
  pitch: number;
}

/** Where skin smoothing applies: a rotated ellipse around the face, frame pixels. */
export interface FaceWindow {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** Rotation (radians, screen space). */
  angle: number;
  /** Face width, for filter radii. */
  size: number;
}

export interface GradeOptions {
  /** The face to smooth (null: no smoothing). */
  face: FaceWindow | null;
  /** Darken the edges (camera frames only, not overlays). */
  vignette: boolean;
}

export type GradeSettings = Pick<EffectSelection, "color" | "colorAmount" | "beauty">;

export interface CharacterRendererLike {
  /**
   * Colour-grade and beautify `source` on the GPU. Returns a region the same
   * size as `source` (to copy back), or null if the GPU isn't available.
   * Transparent pixels stay transparent, so overlays can be graded too.
   */
  grade(source: HTMLCanvasElement, settings: GradeSettings, options: GradeOptions): RenderedRegion | null;
  /**
   * Render `look` at `pose` (frame pixels) onto a transparent background.
   * Returns null if there's nothing to render (e.g. the GPU context was lost
   * or the character is entirely off-frame).
   */
  render(look: LookId, pose: FacePose, motion: SecondaryMotion, options: RenderOptions): RenderedRegion | null;
}

/** Everything a feed needs to wear an effect. Shared by all feeds on a page. */
export interface EffectsRuntime {
  renderer: CharacterRendererLike;
  /** Each video needs its own tracker (VIDEO mode keeps per-stream state). */
  createTracker(): Promise<FaceTrackerLike>;
  /** True on phones/tablets: render a little smaller to save battery. */
  lowPower: boolean;
  /** No WebGL here (or the GPU context was lost): 2D fallbacks, no skin smoothing. */
  lite?: boolean;
}

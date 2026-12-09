import { createCanvas, get2d } from "../canvas.ts";
import {
  characterOf,
  type EffectSelection,
  getEffect,
  hasActiveEffect,
  hasGrade,
  type LookId,
  needsTracking,
  overlaysOf,
  sameEffect,
} from "./catalog.ts";
import { dropFeedDiagnostics, newFeedDiagnostics, poseAngles } from "./diagnostics.ts";
import { expandOutline, type FaceObservation, FacePresence, FaceSmoother, observeFace, Wobble } from "./face-pose.ts";
import { Canvas2DRenderer } from "./fruits-2d.ts";
import { drawOverlays, headFrame, overlayExtent } from "./overlays-2d.ts";
import type { EffectsRuntime, FaceTrackerLike, FaceWindow, RenderedRegion, SecondaryMotion } from "./runtime.ts";

/** Tracking input width. The landmarker crops the face itself, so this is plenty. */
const TRACK_INPUT_WIDTH = 480;
/** Release a tracker that hasn't been needed for this long. */
const IDLE_RELEASE_MS = 20_000;
const RETRY_TRACKER_MS = 4000;
/** First renders upload textures/compile shaders; don't judge the device by them. */
const WARMUP_RENDERS = 8;
/** Render-cost thresholds (ms) for lowering / restoring the overlay resolution. */
const SLOW_RENDER_MS = 16;
const FAST_RENDER_MS = 6;
/** A frame interval this long means the page is struggling (under ~22 fps). */
const SLOW_FRAME_MS = 45;
const SMOOTH_FRAME_MS = 30;
/** Above this cost the effect is a meaningful share of a struggling frame. */
const SHARE_RENDER_MS = 7;
/** Every Nth render waits for the GPU, so GPU-bound devices are measured too. */
const GPU_SAMPLE_EVERY = 12;
/** Renders to wait after a change before judging the new resolution. */
const SETTLE_RENDERS = 24;
const MIN_RENDER_SCALE = 0.5;
const SCALE_STEP = 0.15;
/** Settle windows spent struggling at the minimum scale before this feed switches to 2D hoods. */
const LITE_AFTER_WINDOWS = 3;
/** Face window: a touch wider than the skin outline, so cheeks aren't clipped. */
const OPENING_SCALE_X = 1.07;
const OPENING_SCALE_Y = 1.04;
/** How far overlays may reach past the frame (matches the renderer). */
const MAX_HEADROOM = 0.5;

/** How each hood meets the face: the lip highlight, the inner rim, the shadow on the face. */
interface OpeningStyle {
  lip: string;
  rim: string;
  rimWidth: number;
  inner: string;
}

const OPENING: Record<LookId, OpeningStyle> = {
  strawberry: { lip: "rgba(255, 214, 214, 0.32)", rim: "rgba(120, 12, 36, 0.38)", rimWidth: 0.075, inner: "rgba(80, 10, 24, 0.22)" },
  blueberry: { lip: "rgba(205, 212, 255, 0.3)", rim: "rgba(28, 28, 82, 0.45)", rimWidth: 0.075, inner: "rgba(20, 20, 60, 0.22)" },
  peach: { lip: "rgba(255, 232, 214, 0.36)", rim: "rgba(196, 84, 62, 0.34)", rimWidth: 0.075, inner: "rgba(120, 50, 40, 0.2)" },
  // The face is the avocado's pit: a warm brown ring around it.
  avocado: { lip: "rgba(255, 248, 196, 0.4)", rim: "rgba(118, 70, 30, 0.95)", rimWidth: 0.12, inner: "rgba(70, 40, 15, 0.3)" },
  banana: { lip: "rgba(255, 252, 226, 0.38)", rim: "rgba(160, 118, 22, 0.36)", rimWidth: 0.075, inner: "rgba(90, 60, 10, 0.2)" },
};

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EffectOverlay {
  /** The look with the face window cut out. */
  canvas: HTMLCanvasElement;
  /** Fades out during tracking loss and back in on reacquisition. */
  alpha: number;
  /**
   * Where the canvas belongs, in frame pixels. Hugs the character, so it may
   * extend past the frame edges (headroom for hats, leaves, ears…).
   */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Closed smooth curve through the outline points (midpoint quadratic splines). */
function traceOutline(ctx: CanvasRenderingContext2D, pts: Float32Array, dx: number) {
  const n = pts.length / 2;
  ctx.beginPath();
  ctx.moveTo((pts[(n - 1) * 2] + pts[0]) / 2 + dx, (pts[(n - 1) * 2 + 1] + pts[1]) / 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    ctx.quadraticCurveTo(pts[i * 2] + dx, pts[i * 2 + 1], (pts[i * 2] + pts[j * 2]) / 2 + dx, (pts[i * 2 + 1] + pts[j * 2 + 1]) / 2);
  }
  ctx.closePath();
}

/**
 * Everything one video needs to wear a look: its own face tracker, pose
 * smoothing, and an overlay canvas holding the rendered character with a
 * soft-edged window where the real face shows through.
 *
 * The overlay is only re-rendered when tracking produced a new pose; frames
 * in between reuse it, so GPU work follows the tracking rate, not the display
 * rate. Tracking and rendering rates adapt to how expensive they are here.
 */
export class FaceEffectLayer {
  private runtime: EffectsRuntime | null = null;
  private tracker: FaceTrackerLike | null = null;
  private trackerPending = false;
  private trackerGeneration = 0;
  private retryAt = 0;
  private failures = 0;
  private readonly input = createCanvas(1, 1);
  private readonly overlay = createCanvas(1, 1);
  /** The 3D character with its face window, reused while the pose is unchanged. */
  private readonly character = createCanvas(1, 1);
  private readonly mask = createCanvas(1, 1);
  private characterRect: Rect | null = null;
  private poseDirty = false;
  private selection: EffectSelection | null = null;
  private opening = new Float32Array(0);
  private lip = new Float32Array(0);
  private readonly smoother = new FaceSmoother();
  private readonly presence = new FacePresence();
  private readonly wobble = new Wobble();
  private motion: SecondaryMotion = { roll: 0, pitch: 0 };
  private face: FaceObservation | null = null;
  private lastNeeded = 0;
  private dirty = false;
  private frameIndex = 0;
  private trackCostMs = 0;
  private renderCostMs = 0;
  private gpuCostMs = 0;
  private frameIntervalMs = 0;
  private lastProcessAt = 0;
  private lastAdjustAt = 0;
  private renderScale = 1;
  private maxRenderScale = 1;
  /** This feed draws 2D hoods because the GPU couldn't keep up with 3D ones. */
  private lite: Canvas2DRenderer | null = null;
  /** Scene quality level (0 = full); 1+ tracks at most every 2nd frame. */
  quality = 0;
  private struggleWindows = 0;
  private renderCount = 0;
  private region: Rect = { x: 0, y: 0, width: 1, height: 1 };
  private disposed = false;
  private readonly diag = newFeedDiagnostics();

  /**
   * Apply `selection` to `frame` (the clean, mirrored camera frame): track
   * the face, colour-grade / beautify the frame in place (after tracking and
   * segmentation have read it), and return the overlay to draw on top, or
   * null if there's nothing to draw.
   */
  process(frame: HTMLCanvasElement, selection: EffectSelection | null, runtime: EffectsRuntime | null, now: number): EffectOverlay | null {
    if (this.disposed) return null;
    if (runtime !== this.runtime) {
      this.dropTracker();
      this.runtime = runtime;
      this.maxRenderScale = this.renderScale = runtime?.lowPower ? 0.7 : 1;
      this.renderCostMs = this.gpuCostMs = 0;
      this.renderCount = this.lastAdjustAt = 0;
      this.lite = null;
      this.struggleWindows = 0;
      this.characterRect = null;
    }
    if (!selection || !hasActiveEffect(selection) || !runtime) {
      if (this.selection) this.resetTracking();
      this.selection = null;
      if (this.tracker && now - this.lastNeeded > IDLE_RELEASE_MS) this.dropTracker();
      return null;
    }
    this.lastNeeded = now;
    const interval = now - this.lastProcessAt;
    this.lastProcessAt = now;
    // Ignore gaps (hidden tab, pauses); they say nothing about device speed.
    if (interval > 0 && interval < 250) {
      this.frameIntervalMs = this.frameIntervalMs === 0 ? interval : this.frameIntervalMs * 0.95 + interval * 0.05;
    }
    if (!this.selection || !sameEffect(selection, this.selection)) {
      if (characterOf(selection) !== (this.selection && characterOf(this.selection))) this.characterRect = null;
      this.selection = selection;
      this.poseDirty = true;
    }

    if (needsTracking(selection)) {
      if (!this.tracker) {
        this.ensureTracker(runtime, now);
      } else {
        // Adaptive rate: track every frame where it's cheap, every 2nd/3rd where not.
        this.frameIndex += 1;
        this.diag.stats.frames += 1;
        const every = Math.max(this.trackCostMs > 28 ? 3 : this.trackCostMs > 14 ? 2 : 1, this.quality >= 1 ? 2 : 1);
        if (!this.face || this.frameIndex % every === 0) this.track(frame, now);
      }
    }

    const alpha = this.presence.alpha(now);
    const face = this.face && alpha > 0.001 ? this.face : null;
    if (hasGrade(selection)) this.gradeFrame(runtime, frame, selection, face);
    if (!face || selection.items.length === 0) return null;

    const animated = selection.items.some((id) => getEffect(id).animated);
    if ((this.poseDirty || animated) && !this.renderOverlay(runtime, frame.width, frame.height, now)) return null;
    return { canvas: this.overlay, alpha, ...this.region };
  }

  /** Colour grade + beauty, on the GPU, written back into `frame`. */
  private gradeFrame(runtime: EffectsRuntime, frame: HTMLCanvasElement, selection: EffectSelection, face: FaceObservation | null) {
    let window: FaceWindow | null = null;
    if (face) {
      const { pose } = face;
      const [x, y, z, w] = pose.rotation;
      // Roll of the face's x axis on screen (y down).
      const rx = 1 - 2 * (y * y + z * z);
      const ry = 2 * (x * y + w * z);
      window = { x: pose.x, y: pose.y + pose.size * 0.12, rx: pose.size * 0.56, ry: pose.size * 0.78, angle: -Math.atan2(ry, rx), size: pose.size };
    }
    const started = performance.now();
    const region = runtime.renderer.grade(frame, selection, { face: window, vignette: true });
    if (!region) return;
    copyRegion(frame, region);
    this.diag.stats.gradeCostMs = performance.now() - started;
  }

  private ensureTracker(runtime: EffectsRuntime, now: number) {
    if (this.trackerPending || now < this.retryAt) return;
    this.trackerPending = true;
    const generation = ++this.trackerGeneration;
    runtime.createTracker().then(
      (tracker) => {
        if (this.disposed || generation !== this.trackerGeneration) {
          tracker.close();
          return;
        }
        this.tracker = tracker;
        this.trackerPending = false;
        this.failures = 0;
      },
      (error: unknown) => {
        if (generation !== this.trackerGeneration) return;
        console.warn("[effects] Face tracking could not start:", error);
        this.trackerPending = false;
        this.retryAt = performance.now() + RETRY_TRACKER_MS;
      },
    );
  }

  private dropTracker() {
    this.trackerGeneration += 1;
    this.trackerPending = false;
    this.tracker?.close();
    this.tracker = null;
    this.resetTracking();
  }

  private resetTracking() {
    this.face = null;
    this.smoother.reset();
    this.presence.reset();
    this.wobble.reset();
    this.motion = { roll: 0, pitch: 0 };
  }

  private track(frame: HTMLCanvasElement, now: number) {
    const fw = frame.width;
    const fh = frame.height;
    const iw = Math.min(TRACK_INPUT_WIDTH, fw);
    const ih = Math.max(1, Math.round((iw * fh) / fw));
    if (this.input.width !== iw || this.input.height !== ih) {
      this.input.width = iw;
      this.input.height = ih;
    }
    get2d(this.input).drawImage(frame, 0, 0, iw, ih);

    const started = performance.now();
    const result = this.tracker!.detect(this.input, now);
    const cost = performance.now() - started;
    this.trackCostMs = this.trackCostMs === 0 ? cost : this.trackCostMs * 0.9 + cost * 0.1;

    const stats = this.diag.stats;
    stats.trackCostMs = this.trackCostMs;
    if (!result) {
      stats.failures += 1;
      // Inference keeps failing (e.g. GPU hiccup): start a fresh tracker later.
      if (++this.failures >= 30) {
        this.dropTracker();
        this.retryAt = now + RETRY_TRACKER_MS;
      }
      return;
    }
    this.failures = 0;
    const observation = observeFace(result.landmarks, result.matrix, fw, fh);
    if (!observation) {
      stats.misses += 1;
      return; // no face this frame: presence holds, then fades
    }
    stats.detections += 1;

    if (this.presence.seen(now)) {
      this.smoother.reset();
      this.wobble.reset();
    }
    this.face = this.smoother.update(observation, now);
    this.motion = this.wobble.step(now, this.face.pose.x, this.face.pose.y, this.face.pose.size);
    this.poseDirty = true;
    const { x, y, size, rotation } = this.face.pose;
    stats.pose = { x, y, size, ...poseAngles(rotation) };
  }

  /**
   * Compose the overlay: the 3D character (re-rendered only on a new pose),
   * then 2D accessories and animations, then the colour grade so costumes
   * match the graded camera image. Returns false if nothing could be drawn.
   */
  private renderOverlay(runtime: EffectsRuntime, fw: number, fh: number, now: number): boolean {
    const face = this.face!;
    const selection = this.selection!;
    const look = characterOf(selection);
    const overlays = overlaysOf(selection);
    const s = this.renderScale;
    const started = performance.now();
    const warm = this.renderCount >= WARMUP_RENDERS;
    const sync = warm && this.renderCount % GPU_SAMPLE_EVERY === 0;

    if (look && (this.poseDirty || !this.characterRect)) {
      const renderer = this.lite ?? runtime.renderer;
      const region = renderer.render(look, face.pose, this.motion, { frameWidth: fw, frameHeight: fh, scale: s, sync });
      if (region) {
        const ow = Math.max(1, Math.round(region.sw));
        const oh = Math.max(1, Math.round(region.sh));
        for (const c of [this.character, this.mask]) {
          if (c.width !== ow || c.height !== oh) {
            c.width = ow;
            c.height = oh;
          }
        }
        const ctx = get2d(this.character);
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(region.source, region.sx, region.sy, region.sw, region.sh, 0, 0, ow, oh);
        ctx.globalCompositeOperation = "source-over";
        this.characterRect = { x: region.x, y: region.y, width: region.width, height: region.height };
        this.cutFaceOpening(ctx, face, region.x, region.y, ow / region.width, OPENING[look]);
      } else {
        this.characterRect = null;
      }
    }
    const character = look ? this.characterRect : null;
    if (!character && overlays.length === 0) return false;

    // The overlay hugs the character and every 2D item.
    let rect: Rect | null = character;
    if (overlays.length > 0) {
      const [l, t, r, b] = overlayExtent(overlays);
      const { x, y, size } = face.pose;
      rect = union(rect, { x: x - l * size, y: y - t * size, width: (l + r) * size, height: (t + b) * size });
    }
    const margin = Math.max(fw, fh) * MAX_HEADROOM;
    const x0 = Math.floor(Math.max(-margin, rect!.x));
    const y0 = Math.floor(Math.max(-margin, rect!.y));
    const x1 = Math.ceil(Math.min(fw + margin, rect!.x + rect!.width));
    const y1 = Math.ceil(Math.min(fh + margin, rect!.y + rect!.height));
    if (x1 - x0 < 2 || y1 - y0 < 2) return false;
    const ow = Math.max(1, Math.round((x1 - x0) * s));
    const oh = Math.max(1, Math.round((y1 - y0) * s));
    const k = ow / (x1 - x0);
    if (this.overlay.width !== ow || this.overlay.height !== oh) {
      this.overlay.width = ow;
      this.overlay.height = oh;
    }
    const ctx = get2d(this.overlay);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ow, oh);
    ctx.imageSmoothingEnabled = true;
    if (character) {
      ctx.drawImage(this.character, (character.x - x0) * k, (character.y - y0) * k, character.width * k, character.height * k);
    }
    if (overlays.length > 0) drawOverlays(ctx, headFrame(face, x0, y0, k), overlays, now / 1000);
    if (selection.color && selection.colorAmount > 0) {
      const graded = runtime.renderer.grade(this.overlay, { ...selection, beauty: { smooth: 0, glow: 0, warm: selection.beauty.warm } }, { face: null, vignette: false });
      if (graded) copyRegion(this.overlay, graded);
    }
    this.region = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };

    const cost = performance.now() - started;
    this.renderCount += 1;
    if (warm) this.adapt(cost, sync);
    this.poseDirty = false;
    const stats = this.diag.stats;
    stats.renders += 1;
    stats.renderCostMs = this.renderCostMs;
    stats.gpuCostMs = this.gpuCostMs;
    stats.frameIntervalMs = this.frameIntervalMs;
    stats.renderScale = this.renderScale;
    return true;
  }

  /**
   * Adaptive overlay resolution. CPU timings alone miss GPU-bound devices
   * (WebGL calls return before the GPU has drawn anything), so every Nth
   * render is timed with a GPU sync, and a struggling frame rate counts too.
   * Too slow → render smaller (the overlay is scaled up when drawn); cheap
   * again for a while → restore quality. Hysteresis avoids flapping.
   */
  private adapt(cost: number, synced: boolean) {
    if (synced) this.gpuCostMs = this.gpuCostMs === 0 ? cost : this.gpuCostMs * 0.7 + cost * 0.3;
    else this.renderCostMs = this.renderCostMs === 0 ? cost : this.renderCostMs * 0.9 + cost * 0.1;
    const effective = Math.max(this.renderCostMs, this.gpuCostMs);
    const settled = this.renderCount - this.lastAdjustAt >= SETTLE_RENDERS;
    const struggling = this.frameIntervalMs > SLOW_FRAME_MS && effective > SHARE_RENDER_MS;
    if (this.lite) return;
    const slow = effective > SLOW_RENDER_MS || (struggling && settled);
    if (slow && settled && this.renderScale <= MIN_RENDER_SCALE) {
      // Already as small as it goes and still too slow: fall back to 2D hoods.
      this.lastAdjustAt = this.renderCount;
      this.renderCostMs = this.gpuCostMs = 0;
      if (++this.struggleWindows >= LITE_AFTER_WINDOWS) {
        console.info("[effects] 3D effects are too heavy here; using 2D hoods for this feed.");
        this.lite = new Canvas2DRenderer();
        this.diag.stats.lite = true;
      }
      return;
    }
    if (!slow) this.struggleWindows = 0;
    if (slow && this.renderScale > MIN_RENDER_SCALE) {
      this.renderScale = Math.max(MIN_RENDER_SCALE, this.renderScale - SCALE_STEP);
      this.renderCostMs = this.gpuCostMs = 0;
      this.lastAdjustAt = this.renderCount;
    } else if (
      effective < FAST_RENDER_MS &&
      this.frameIntervalMs < SMOOTH_FRAME_MS &&
      this.renderScale < this.maxRenderScale &&
      this.renderCount - this.lastAdjustAt >= 90
    ) {
      this.renderScale = Math.min(this.maxRenderScale, this.renderScale + SCALE_STEP);
      this.lastAdjustAt = this.renderCount;
    }
  }

  /**
   * Show the real face through the costume, like a soft hood: a gentle
   * shaded lip where the costume curls in, a feathered window, and a faint
   * shadow cast onto the face edge, so the face sits *inside* the look.
   *
   * `ox`, `oy` and `s` map frame pixels to overlay pixels. Soft edges use the
   * "draw off-canvas, keep only the shadow" technique, which (unlike
   * ctx.filter) works in every browser including Safari.
   */
  private cutFaceOpening(ctx: CanvasRenderingContext2D, face: FaceObservation, ox: number, oy: number, s: number, style: OpeningStyle) {
    if (this.opening.length !== face.oval.length) {
      this.opening = new Float32Array(face.oval.length);
      this.lip = new Float32Array(face.oval.length);
    }
    const pts = expandOutline(face.oval, OPENING_SCALE_X, OPENING_SCALE_Y, this.opening);
    const lip = expandOutline(face.oval, OPENING_SCALE_X * 1.07, OPENING_SCALE_Y * 1.05, this.lip);
    for (let i = 0; i < pts.length; i += 2) {
      pts[i] = (pts[i] - ox) * s;
      pts[i + 1] = (pts[i + 1] - oy) * s;
      lip[i] = (lip[i] - ox) * s;
      lip[i + 1] = (lip[i + 1] - oy) * s;
    }
    const size = face.pose.size * s;
    const w = this.character.width;
    const h = this.character.height;
    const off = w * 2 + size * 8; // far enough that the shape itself is never visible
    const feather = Math.max(2, size * 0.05);

    // Only the area around the face needs work.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minY = Math.min(minY, pts[i + 1]);
      maxY = Math.max(maxY, pts[i + 1]);
    }
    const pad = feather * 3 + size * 0.1;
    const bx = Math.max(0, Math.floor(minX - pad));
    const by = Math.max(0, Math.floor(minY - pad));
    const bw = Math.min(w, Math.ceil(maxX + pad)) - bx;
    const bh = Math.min(h, Math.ceil(maxY + pad)) - by;
    if (bw <= 0 || bh <= 0) return;

    // 1. Lip: the costume curls inward, so the band around the window turns
    //    a little deeper in tone, with a soft highlight just outside it.
    ctx.save();
    ctx.globalCompositeOperation = "source-atop"; // only on the costume itself
    ctx.shadowOffsetX = off;
    ctx.shadowColor = style.lip;
    ctx.shadowBlur = size * 0.05;
    ctx.lineWidth = size * 0.035;
    ctx.strokeStyle = "#000";
    traceOutline(ctx, lip, -off);
    ctx.stroke();
    ctx.shadowColor = style.rim;
    ctx.shadowBlur = size * 0.07;
    ctx.lineWidth = size * style.rimWidth;
    traceOutline(ctx, pts, -off);
    ctx.stroke();
    ctx.restore();

    // 2. Feathered window: build a soft mask, then erase it from the overlay.
    const m = get2d(this.mask);
    m.clearRect(bx, by, bw, bh);
    m.save();
    m.shadowOffsetX = off;
    m.shadowColor = "#000";
    m.shadowBlur = feather;
    m.fillStyle = "#000";
    traceOutline(m, pts, -off);
    m.fill();
    m.restore();
    ctx.globalCompositeOperation = "destination-out";
    ctx.drawImage(this.mask, bx, by, bw, bh, bx, by, bw, bh);
    ctx.globalCompositeOperation = "source-over";

    // 3. A faint, warm shadow just inside the window, on the face itself.
    ctx.save();
    traceOutline(ctx, pts, 0);
    ctx.clip();
    ctx.shadowOffsetX = off;
    ctx.shadowColor = style.inner;
    ctx.shadowBlur = size * 0.07;
    ctx.lineWidth = size * 0.05;
    ctx.strokeStyle = "#000";
    traceOutline(ctx, pts, -off);
    ctx.stroke();
    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    dropFeedDiagnostics(this.diag.id);
    this.dropTracker();
    for (const c of [this.input, this.overlay, this.character, this.mask]) {
      c.width = 0;
      c.height = 0;
    }
  }
}

function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** Replace `target`'s pixels with a same-size rendered region. */
function copyRegion(target: HTMLCanvasElement, region: RenderedRegion) {
  const ctx = get2d(target);
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(region.source, region.sx, region.sy, region.sw, region.sh, 0, 0, target.width, target.height);
  ctx.globalCompositeOperation = "source-over";
}

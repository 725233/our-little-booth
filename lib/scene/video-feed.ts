import { FaceEffectLayer } from "../effects/face-effect-layer.ts";
import { createCanvas, get2d } from "../canvas.ts";
import { drawPlacedOverlay } from "./overlay.ts";
import type { PersonMask } from "@/lib/segmentation/person-segmenter";
import type { FeedUpdateOptions, ParticipantFeed, ParticipantLayer, PlacedOverlay } from "./feeds.ts";

/** Longest side of the working frame; keeps per-frame cost bounded on 4K cams. */
const MAX_FRAME_WIDTH = 960;
/** Segmentation input width. The model works at 256×256 internally. */
const SEG_INPUT_WIDTH = 256;
/** Confidence → alpha ramp: below LOW is background, above HIGH is person. */
const EDGE_LOW = 0.3;
const EDGE_HIGH = 0.72;
/** Weight of the newest mask in the temporal blend (lower = steadier edges). */
const TEMPORAL_WEIGHT = 0.6;
/**
 * Mask columns faded out at the frame's left and right edges, so a shoulder
 * cut off by the camera's field of view ends softly instead of in a hard
 * vertical line when the frame sits inside the stage. Not applied at the
 * bottom, where the body naturally continues out of the photo.
 */
const SIDE_FEATHER = 4;
/** Framing assistance: gap kept above a tall effect, and the most it may zoom out (fractions of frame height). */
const FIT_MARGIN = 0.02;
const FIT_MAX = 0.35;
/** Working frame width at quality level 2 (thermal relief). */
const REDUCED_FRAME_WIDTH = 640;
/**
 * Without a new camera frame there is nothing new to segment, track or grade.
 * If frame callbacks stop arriving (paused video, a browser that doesn't fire
 * them for off-screen videos), still process at this interval.
 */
const STALE_FRAME_MS = 250;

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/**
 * Turns any <video> (local webcam now, a remote WebRTC stream in Phase 2)
 * into an opaque frame plus a background-removed cutout.
 *
 * Per frame: copy the video (mirrored if asked) → run the segmenter on a
 * small 256px copy → smooth the mask over time and space → scale the mask up
 * with bilinear filtering (soft edges) → keep only the person's pixels.
 * Segmentation automatically runs every 2nd or 3rd frame on slow devices; the
 * latest mask is reused in between so the video itself stays smooth.
 *
 * AR effects (Phase 4): segmentation and face tracking both read the clean
 * frame; the cutout is built from the clean frame; only then is the effect
 * overlay drawn — exactly once onto the frame. With a background it travels
 * beside the cutout and the compositor draws it on top, so a costume can
 * extend past both the person's silhouette and the camera frame's edges
 * without being cut away, and nothing is ever applied twice.
 */

export class VideoFeed implements ParticipantFeed {
  private readonly frame = createCanvas(1, 1);
  private readonly cutout = createCanvas(1, 1);
  private readonly input = createCanvas(1, 1);
  private readonly mask = createCanvas(1, 1);
  private maskImage: ImageData | null = null;
  private smooth: Float32Array | null = null;
  private blurred: Float32Array | null = null;
  private hasFrame = false;
  private hasMask = false;
  private frameIndex = 0;
  private segmentCostMs = 0;
  private overlay: PlacedOverlay | null = null;
  /** Smoothed extra headroom (frame px) added above the camera image when fitting effects. */
  private fitHead = 0;
  private readonly effect = new FaceEffectLayer();
  /** Camera frames presented (via requestVideoFrameCallback) vs. processed. */
  private presented = 0;
  private processed = -1;
  private lastProcessedAt = 0;
  private lastMirror: boolean | null = null;
  private lastEffect: FeedUpdateOptions["effect"] = undefined;
  private lastSegmenter: FeedUpdateOptions["segmenter"] | undefined = undefined;
  private lastRuntime: FeedUpdateOptions["effects"] = undefined;
  private watched: FrameCallbackVideo | null = null;
  private watchHandle = 0;
  /** True once a frame callback has fired: frames can be counted. */
  private counting = false;
  private readonly getVideo: () => HTMLVideoElement | null;
  private readonly maxWidth: number;

  constructor(
    getVideo: () => HTMLVideoElement | null,
    /** Lower this for remote feeds on phones to save CPU. */
    maxWidth = MAX_FRAME_WIDTH,
  ) {
    this.getVideo = getVideo;
    this.maxWidth = maxWidth;
  }

  update({ segmenter, mirror, effect = null, effects = null, quality = 0 }: FeedUpdateOptions): void {
    const video = this.getVideo();
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      this.hasFrame = false;
      this.overlay = null;
      return;
    }
    this.watch(video);

    // Same camera frame and same settings: the last result still stands.
    // (Animated effects then run at the camera's frame rate, which is plenty.)
    const now = performance.now();
    const fresh =
      !this.counting ||
      this.presented !== this.processed ||
      now - this.lastProcessedAt > STALE_FRAME_MS ||
      mirror !== this.lastMirror ||
      effect !== this.lastEffect ||
      segmenter !== this.lastSegmenter ||
      effects !== this.lastRuntime;
    if (this.hasFrame && !fresh) return;
    this.processed = this.presented;
    this.lastProcessedAt = now;
    this.lastMirror = mirror;
    this.lastEffect = effect;
    this.lastSegmenter = segmenter;
    this.lastRuntime = effects;

    const maxWidth = quality >= 2 ? Math.min(this.maxWidth, REDUCED_FRAME_WIDTH) : this.maxWidth;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const fw = Math.round(video.videoWidth * scale);
    const fh = Math.round(video.videoHeight * scale);
    if (this.frame.width !== fw || this.frame.height !== fh) {
      this.frame.width = this.cutout.width = fw;
      this.frame.height = this.cutout.height = fh;
      this.input.width = SEG_INPUT_WIDTH;
      this.input.height = Math.round((SEG_INPUT_WIDTH * fh) / fw);
      this.hasMask = false;
      this.smooth = null;
    }

    const fctx = get2d(this.frame);
    fctx.save();
    if (mirror) {
      fctx.translate(fw, 0);
      fctx.scale(-1, 1);
    }
    fctx.drawImage(video, 0, 0, fw, fh);
    fctx.restore();
    this.hasFrame = true;

    if (segmenter) {
      this.segment(segmenter, quality);
    } else {
      this.hasMask = false;
      this.smooth = null;
    }

    // Track the clean frame, then colour-grade it in place, before the cutout
    // is built from it (segmentation above already read the clean frame).
    this.effect.quality = quality;
    const overlay = this.effect.process(this.frame, effect, effects, now);

    if (this.hasMask) {
      const cctx = get2d(this.cutout);
      cctx.globalCompositeOperation = "copy";
      cctx.drawImage(this.frame, 0, 0);
      cctx.globalCompositeOperation = "destination-in";
      cctx.imageSmoothingEnabled = true;
      cctx.imageSmoothingQuality = "high";
      cctx.drawImage(this.mask, 0, 0, fw, fh);
      cctx.globalCompositeOperation = "source-over";
    }
    this.overlay = overlay;
    this.updateFit(effect?.fit === true && this.hasMask, overlay, fh);
    if (overlay) drawPlacedOverlay(fctx, overlay, 0, 0, 1);
  }

  /**
   * Ease the zoom-out that keeps a tall effect inside the photo: quick to make
   * room, slow to give it back (so a blink of lost tracking doesn't pump).
   */
  private updateFit(enabled: boolean, overlay: PlacedOverlay | null, fh: number): void {
    const want = enabled && overlay ? Math.min(FIT_MAX * fh, Math.max(0, FIT_MARGIN * fh - overlay.y)) : 0;
    const rate = want > this.fitHead ? 0.2 : overlay ? 0.1 : 0.03;
    this.fitHead += (want - this.fitHead) * rate;
    if (want === 0 && this.fitHead < 0.5) this.fitHead = 0;
  }

  /** Count presented camera frames, so unchanged frames aren't processed twice. */
  private watch(video: FrameCallbackVideo): void {
    if (video === this.watched) return;
    this.unwatch();
    this.watched = video;
    if (typeof video.requestVideoFrameCallback !== "function") return;
    const onFrame = () => {
      if (this.watched !== video) return;
      this.presented += 1;
      this.counting = true;
      this.watchHandle = video.requestVideoFrameCallback!(onFrame);
    };
    this.watchHandle = video.requestVideoFrameCallback(onFrame);
  }

  private unwatch(): void {
    if (this.watched && this.watchHandle) this.watched.cancelVideoFrameCallback?.(this.watchHandle);
    this.watched = null;
    this.watchHandle = 0;
    this.counting = false;
  }

  private segment(segmenter: NonNullable<FeedUpdateOptions["segmenter"]>, quality: number): void {
    // Adaptive rate: skip segmentation on some frames if it's expensive here
    // (or the scene governor asks for relief).
    this.frameIndex += 1;
    const every = Math.max(this.segmentCostMs > 45 ? 3 : this.segmentCostMs > 22 ? 2 : 1, quality >= 1 ? 2 : 1);
    if (!this.hasMask || this.frameIndex % every === 0) {
      get2d(this.input).drawImage(this.frame, 0, 0, this.input.width, this.input.height);
      const started = performance.now();
      const result: PersonMask | null = segmenter.segment(this.input);
      const cost = performance.now() - started;
      this.segmentCostMs = this.segmentCostMs === 0 ? cost : this.segmentCostMs * 0.9 + cost * 0.1;
      if (result) this.updateMask(result);
    }
  }

  /** Temporal blend → 3×3 blur → smoothstep, written into the mask's alpha. */
  private updateMask({ data, width, height }: PersonMask): void {
    const n = width * height;
    if (!this.smooth || this.smooth.length !== n || this.mask.width !== width || this.mask.height !== height) {
      this.mask.width = width;
      this.mask.height = height;
      this.smooth = new Float32Array(data);
      this.blurred = new Float32Array(n);
      this.maskImage = get2d(this.mask).createImageData(width, height);
      // White RGB; only alpha matters for destination-in.
      this.maskImage.data.fill(255);
    } else {
      const s = this.smooth;
      for (let i = 0; i < n; i++) s[i] += (data[i] - s[i]) * TEMPORAL_WEIGHT;
    }

    const s = this.smooth;
    const b = this.blurred!;
    for (let y = 0; y < height; y++) {
      const y0 = y > 0 ? y - 1 : y;
      const y1 = y < height - 1 ? y + 1 : y;
      for (let x = 0; x < width; x++) {
        const x0 = x > 0 ? x - 1 : x;
        const x1 = x < width - 1 ? x + 1 : x;
        b[y * width + x] =
          (s[y0 * width + x0] + s[y0 * width + x] + s[y0 * width + x1] +
            s[y * width + x0] + s[y * width + x] * 2 + s[y * width + x1] +
            s[y1 * width + x0] + s[y1 * width + x] + s[y1 * width + x1]) /
          10;
      }
    }

    const out = this.maskImage!.data;
    const range = EDGE_HIGH - EDGE_LOW;
    for (let i = 0; i < n; i++) {
      let t = (b[i] - EDGE_LOW) / range;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      out[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
    }
    const feather = Math.min(SIDE_FEATHER, width >> 3);
    for (let k = 0; k < feather; k++) {
      const f = (k + 0.5) / feather;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        out[(row + k) * 4 + 3] *= f;
        out[(row + width - 1 - k) * 4 + 3] *= f;
      }
    }
    get2d(this.mask).putImageData(this.maskImage!, 0, 0);
    this.hasMask = true;
  }

  layer(): ParticipantLayer | null {
    if (!this.hasFrame) return null;
    if (!this.hasMask) return { frame: this.frame, cutout: null };
    const layer: ParticipantLayer = { frame: this.frame, cutout: this.cutout, overlay: this.overlay };
    if (this.fitHead > 0) {
      // A content rect that starts above the image makes the compositor scale
      // the person down so image + headroom fill the slot height.
      layer.content = { x: 0, y: -this.fitHead, width: this.frame.width, height: this.frame.height + this.fitHead };
    }
    return layer;
  }

  dispose(): void {
    this.unwatch();
    this.effect.dispose();
    // Shrinking canvases releases their backing memory promptly.
    for (const c of [this.frame, this.cutout, this.input, this.mask]) {
      c.width = 0;
      c.height = 0;
    }
    this.smooth = this.blurred = null;
    this.maskImage = null;
    this.hasFrame = this.hasMask = false;
    this.overlay = null;
    this.fitHead = 0;
  }
}

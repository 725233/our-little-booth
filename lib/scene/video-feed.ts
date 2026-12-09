import { createCanvas, get2d } from "@/lib/canvas";
import type { PersonMask } from "@/lib/segmentation/person-segmenter";
import type { FeedUpdateOptions, ParticipantFeed, ParticipantLayer } from "./feeds";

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
 * Turns any <video> (local webcam now, a remote WebRTC stream in Phase 2)
 * into an opaque frame plus a background-removed cutout.
 *
 * Per frame: copy the video (mirrored if asked) → run the segmenter on a
 * small 256px copy → smooth the mask over time and space → scale the mask up
 * with bilinear filtering (soft edges) → keep only the person's pixels.
 * Segmentation automatically runs every 2nd or 3rd frame on slow devices; the
 * latest mask is reused in between so the video itself stays smooth.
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

  constructor(
    private readonly getVideo: () => HTMLVideoElement | null,
    /** Lower this for remote feeds on phones to save CPU. */
    private readonly maxWidth = MAX_FRAME_WIDTH,
  ) {}

  update({ segmenter, mirror }: FeedUpdateOptions): void {
    const video = this.getVideo();
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      this.hasFrame = false;
      return;
    }

    const scale = Math.min(1, this.maxWidth / video.videoWidth);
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

    if (!segmenter) {
      this.hasMask = false;
      this.smooth = null;
      return;
    }

    // Adaptive rate: skip segmentation on some frames if it's expensive here.
    this.frameIndex += 1;
    const every = this.segmentCostMs > 45 ? 3 : this.segmentCostMs > 22 ? 2 : 1;
    if (!this.hasMask || this.frameIndex % every === 0) {
      get2d(this.input).drawImage(this.frame, 0, 0, this.input.width, this.input.height);
      const started = performance.now();
      const result: PersonMask | null = segmenter.segment(this.input);
      const cost = performance.now() - started;
      this.segmentCostMs = this.segmentCostMs === 0 ? cost : this.segmentCostMs * 0.9 + cost * 0.1;
      if (result) this.updateMask(result);
    }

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
    get2d(this.mask).putImageData(this.maskImage!, 0, 0);
    this.hasMask = true;
  }

  layer(): ParticipantLayer | null {
    if (!this.hasFrame) return null;
    return { frame: this.frame, cutout: this.hasMask ? this.cutout : null };
  }

  dispose(): void {
    // Shrinking canvases releases their backing memory promptly.
    for (const c of [this.frame, this.cutout, this.input, this.mask]) {
      c.width = 0;
      c.height = 0;
    }
    this.smooth = this.blurred = null;
    this.maskImage = null;
    this.hasFrame = this.hasMask = false;
  }
}

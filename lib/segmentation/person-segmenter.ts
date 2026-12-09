import type { ImageSegmenter } from "@mediapipe/tasks-vision";

/** Both files are served from this app's origin; nothing leaves the browser. */
const WASM_BASE = "/mediapipe/wasm";
const MODEL_URL = "/models/selfie_segmenter.tflite";

export interface PersonMask {
  /** Person confidence per pixel, 0..1. Reused between calls; copy if kept. */
  data: Float32Array;
  width: number;
  height: number;
}

/**
 * Thin wrapper around MediaPipe's ImageSegmenter running the lightweight
 * selfie segmenter (256×256, ~250 KB). It tries the GPU delegate first and
 * falls back to CPU, and always reports the *person* probability regardless
 * of how the model orders its categories.
 */
export class PersonSegmenter {
  private lastTimestamp = 0;
  private buffer = new Float32Array(0);
  private closed = false;
  private failures = 0;
  /** Called once if inference keeps failing at runtime (e.g. GPU context lost). */
  onBroken: (() => void) | null = null;

  private constructor(
    private readonly segmenter: ImageSegmenter,
    /** Index of the background mask, or -1 if the model outputs person only. */
    private readonly backgroundIndex: number,
    private readonly personIndex: number,
    readonly delegate: "GPU" | "CPU",
  ) {}

  static async create(): Promise<PersonSegmenter> {
    // Loaded on demand so the ~150 KB library isn't in the initial bundle.
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);

    const make = (delegate: "GPU" | "CPU") =>
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });

    let segmenter: ImageSegmenter;
    let delegate: "GPU" | "CPU" = "GPU";
    try {
      segmenter = await make("GPU");
    } catch {
      delegate = "CPU";
      segmenter = await make("CPU");
    }

    // selfie_segmenter has a single "selfie" (person) category; multiclass
    // models put "background" first. Handle both.
    const labels = segmenter.getLabels().map((l) => l.toLowerCase());
    const backgroundIndex = labels.length > 1 ? labels.indexOf("background") : -1;
    const named = labels.findIndex((l) => l === "person" || l === "selfie");
    const personIndex = named >= 0 ? named : 0;

    return new PersonSegmenter(segmenter, backgroundIndex, personIndex, delegate);
  }

  /** Segment one frame. Runs synchronously; returns null if no mask came back. */
  segment(input: HTMLCanvasElement): PersonMask | null {
    if (this.closed) return null;
    // VIDEO mode needs strictly increasing timestamps.
    const timestamp = Math.max(performance.now(), this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;

    let mask: PersonMask | null = null;
    try {
      this.segmenter.segmentForVideo(input, timestamp, (result) => {
        const masks = result.confidenceMasks;
        if (!masks || masks.length === 0) return;
        const useBackground = this.backgroundIndex >= 0 && masks.length > this.backgroundIndex;
        const source = masks[useBackground ? this.backgroundIndex : Math.min(this.personIndex, masks.length - 1)];
        const values = source.getAsFloat32Array();
        if (this.buffer.length !== values.length) this.buffer = new Float32Array(values.length);
        if (useBackground) {
          for (let i = 0; i < values.length; i++) this.buffer[i] = 1 - values[i];
        } else {
          this.buffer.set(values);
        }
        mask = { data: this.buffer, width: source.width, height: source.height };
      });
      this.failures = 0;
    } catch (error) {
      this.failures += 1;
      if (this.failures === 1) console.warn("[segmenter] Frame failed:", error);
      if (this.failures === 5) this.onBroken?.();
    }
    return mask;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.segmenter.close();
  }
}

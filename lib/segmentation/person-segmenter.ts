import type { ImageSegmenter } from "@mediapipe/tasks-vision";
import { quietMediaPipeInfoLogs } from "@/lib/mediapipe-logs";

/** Both files are served from this app's origin; nothing leaves the browser. */
const WASM_BASE = "/mediapipe/wasm";
/**
 * Two variants of the same ~250 KB selfie model. The landscape one (256×144)
 * matches 16:9 webcams without stretching and leaks far less background at the
 * shoulders; the square one (256×256) is used for portrait (phone) frames and
 * is only loaded once such a frame shows up.
 */
const MODEL_URLS = {
  landscape: "/models/selfie_segmenter_landscape.tflite",
  square: "/models/selfie_segmenter.tflite",
} as const;
type Variant = keyof typeof MODEL_URLS;

type Make = (variant: Variant, delegate: "GPU" | "CPU") => Promise<ImageSegmenter>;

interface Engine {
  segmenter: ImageSegmenter;
  /** Index of the background mask, or -1 if the model outputs person only. */
  backgroundIndex: number;
  personIndex: number;
}

function toEngine(segmenter: ImageSegmenter): Engine {
  // selfie_segmenter has a single "selfie" (person) category; multiclass
  // models put "background" first. Handle both.
  const labels = segmenter.getLabels().map((l) => l.toLowerCase());
  const backgroundIndex = labels.length > 1 ? labels.indexOf("background") : -1;
  const named = labels.findIndex((l) => l === "person" || l === "selfie");
  return { segmenter, backgroundIndex, personIndex: named >= 0 ? named : 0 };
}

export interface PersonMask {
  /** Person confidence per pixel, 0..1. Reused between calls; copy if kept. */
  data: Float32Array;
  width: number;
  height: number;
}

/**
 * Thin wrapper around MediaPipe's ImageSegmenter running the lightweight
 * selfie segmenter (~250 KB, landscape or square variant). It tries the GPU delegate first and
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

  private square: Engine | null = null;
  private squareLoading = false;

  private constructor(
    private readonly landscape: Engine,
    private readonly make: Make,
    readonly delegate: "GPU" | "CPU",
  ) {}

  static async create(): Promise<PersonSegmenter> {
    quietMediaPipeInfoLogs();
    // Loaded on demand so the ~150 KB library isn't in the initial bundle.
    const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);

    const make: Make = (variant, delegate) =>
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URLS[variant], delegate },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });

    let segmenter: ImageSegmenter;
    let delegate: "GPU" | "CPU" = "GPU";
    try {
      segmenter = await make("landscape", "GPU");
    } catch {
      delegate = "CPU";
      segmenter = await make("landscape", "CPU");
    }
    return new PersonSegmenter(toEngine(segmenter), make, delegate);
  }

  /** Portrait frames use the square model once it has loaded (landscape until then). */
  private engineFor(input: HTMLCanvasElement): Engine {
    if (input.height <= input.width) return this.landscape;
    if (this.square) return this.square;
    if (!this.squareLoading) {
      this.squareLoading = true;
      this.make("square", this.delegate).then(
        (segmenter) => {
          if (this.closed) segmenter.close();
          else this.square = toEngine(segmenter);
        },
        (error: unknown) => console.warn("[segmenter] Portrait model unavailable:", error),
      );
    }
    return this.landscape;
  }

  /** Segment one frame. Runs synchronously; returns null if no mask came back. */
  segment(input: HTMLCanvasElement): PersonMask | null {
    if (this.closed) return null;
    // VIDEO mode needs strictly increasing timestamps.
    const timestamp = Math.max(performance.now(), this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;

    let mask: PersonMask | null = null;
    try {
      const engine = this.engineFor(input);
      engine.segmenter.segmentForVideo(input, timestamp, (result) => {
        const masks = result.confidenceMasks;
        if (!masks || masks.length === 0) return;
        const useBackground = engine.backgroundIndex >= 0 && masks.length > engine.backgroundIndex;
        const source = masks[useBackground ? engine.backgroundIndex : Math.min(engine.personIndex, masks.length - 1)];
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
    this.landscape.segmenter.close();
    this.square?.segmenter.close();
    this.square = null;
  }
}

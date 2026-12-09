import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { quietMediaPipeInfoLogs } from "../mediapipe-logs";
import { effectsDiagnostics } from "./diagnostics";
import type { FaceTrackerLike, TrackResult } from "./runtime";

/** Served from this app's origin; no video or face data ever leaves the browser. */
const WASM_BASE = "/mediapipe/wasm";
const MODEL_URL = "/models/face_landmarker.task";

type VisionModule = typeof import("@mediapipe/tasks-vision");

interface VisionAssets {
  vision: VisionModule;
  fileset: Awaited<ReturnType<VisionModule["FilesetResolver"]["forVisionTasks"]>>;
  model: Uint8Array;
}

let assets: Promise<VisionAssets> | null = null;

/** Load the library, runtime and model once; every tracker reuses them. */
function loadAssets(): Promise<VisionAssets> {
  quietMediaPipeInfoLogs();
  assets ??= (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const [fileset, response] = await Promise.all([
      vision.FilesetResolver.forVisionTasks(WASM_BASE),
      fetch(MODEL_URL),
    ]);
    if (!response.ok) throw new Error(`Face model unavailable (${response.status})`);
    const model = new Uint8Array(await response.arrayBuffer());
    return { vision, fileset, model };
  })().catch((error: unknown) => {
    assets = null; // allow a later retry
    throw error;
  });
  return assets;
}

/** Start downloading the tracker early (e.g. while the effects panel opens). */
export function preloadFaceTracking(): Promise<void> {
  return loadAssets().then(() => undefined);
}

/**
 * MediaPipe Face Landmarker in VIDEO mode (it tracks between frames, which
 * is both faster and steadier than detecting from scratch). GPU first, CPU
 * fallback. One instance per video stream.
 */
export class FaceTracker implements FaceTrackerLike {
  private readonly landmarker: FaceLandmarker;
  private lastTimestamp = 0;
  private failures = 0;
  private closed = false;
  readonly delegate: "GPU" | "CPU";

  private constructor(landmarker: FaceLandmarker, delegate: "GPU" | "CPU") {
    this.landmarker = landmarker;
    this.delegate = delegate;
  }

  static async create(): Promise<FaceTracker> {
    const { vision, fileset, model } = await loadAssets();
    const make = (delegate: "GPU" | "CPU") =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        // A copy per instance, in case the runtime takes ownership of the buffer.
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true,
      });
    try {
      const tracker = new FaceTracker(await make("GPU"), "GPU");
      effectsDiagnostics.delegate = "GPU";
      return tracker;
    } catch {
      const tracker = new FaceTracker(await make("CPU"), "CPU");
      effectsDiagnostics.delegate = "CPU";
      return tracker;
    }
  }

  detect(input: HTMLCanvasElement, timestampMs: number): TrackResult | null {
    if (this.closed || this.failures >= 5) return null;
    // VIDEO mode requires strictly increasing timestamps.
    const timestamp = Math.max(timestampMs, this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;
    try {
      const result = this.landmarker.detectForVideo(input, timestamp);
      this.failures = 0;
      return {
        landmarks: result.faceLandmarks[0] ?? null,
        matrix: result.facialTransformationMatrixes?.[0]?.data ?? null,
      };
    } catch (error) {
      this.failures += 1;
      if (this.failures === 1) console.warn("[effects] Face tracking frame failed:", error);
      return null;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.landmarker.close();
  }
}

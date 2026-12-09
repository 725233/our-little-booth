import type { Quat } from "./face-pose.ts";

/**
 * Development-only counters for AR effects (tracking hit rate, per-stage cost,
 * adaptive quality). Exposed as `window.__olbEffects` in `next dev` so
 * automated browser tests can read them; never exposed in production builds.
 */
export interface FeedDiagnostics {
  frames: number;
  detections: number;
  misses: number;
  failures: number;
  renders: number;
  trackCostMs: number;
  renderCostMs: number;
  /** Render cost including GPU time (sampled with a GPU sync). */
  gpuCostMs: number;
  /** Last colour/beauty pass cost (CPU side). */
  gradeCostMs: number;
  /** Smoothed interval between processed frames. */
  frameIntervalMs: number;
  renderScale: number;
  /** Switched to 2D hoods (GPU too slow for 3D). */
  lite: boolean;
  /** Latest smoothed pose in degrees/pixels (frame space). */
  pose: { x: number; y: number; size: number; yaw: number; pitch: number; roll: number } | null;
}

export const effectsDiagnostics: {
  delegate: string | null;
  feeds: Record<number, FeedDiagnostics>;
  /** Scene quality governor (level 0..2, smoothed frame work and interval). */
  scene: { level: number; workMs: number; intervalMs: number } | null;
  /** Three.js resource counts (leak check when switching effects). */
  gpu: { geometries: number; textures: number; programs: number } | null;
} = {
  delegate: null,
  feeds: {},
  scene: null,
  gpu: null,
};

let nextId = 1;
export function newFeedDiagnostics(): { id: number; stats: FeedDiagnostics } {
  const stats: FeedDiagnostics = {
    frames: 0,
    detections: 0,
    misses: 0,
    failures: 0,
    renders: 0,
    trackCostMs: 0,
    renderCostMs: 0,
    gpuCostMs: 0,
    frameIntervalMs: 0,
    gradeCostMs: 0,
    renderScale: 1,
    lite: false,
    pose: null,
  };
  const id = nextId++;
  effectsDiagnostics.feeds[id] = stats;
  return { id, stats };
}

export function dropFeedDiagnostics(id: number): void {
  delete effectsDiagnostics.feeds[id];
}

/** Head angles in degrees from a view-space quaternion. */
export function poseAngles(q: Quat): { yaw: number; pitch: number; roll: number } {
  const [x, y, z, w] = q;
  // Forward (0,0,1) and right (1,0,0) axes after rotation.
  const fx = 2 * (x * z + w * y);
  const fy = 2 * (y * z - w * x);
  const fz = 1 - 2 * (x * x + y * y);
  const rx = 1 - 2 * (y * y + z * z);
  const ry = 2 * (x * y + w * z);
  const deg = 180 / Math.PI;
  return { yaw: Math.atan2(fx, fz) * deg, pitch: Math.asin(Math.max(-1, Math.min(1, fy))) * deg, roll: Math.atan2(ry, rx) * deg };
}

if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
  (window as unknown as { __olbEffects: typeof effectsDiagnostics }).__olbEffects = effectsDiagnostics;
}

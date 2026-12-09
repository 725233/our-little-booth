import { type LookId, LOOKS } from "./catalog";
import type { EffectsRuntime, FaceTrackerLike } from "./runtime";

/**
 * Owns the lazily loaded AR effect engines (Three.js renderer + MediaPipe
 * Face Landmarker). Components `acquire()` while anyone in the booth wears an
 * effect and `release()` after; with no holders, GPU and WASM memory is freed.
 * Nothing is downloaded until an effect is first chosen.
 */
export type EffectsStatus = "idle" | "loading" | "ready" | "failed";
export type EffectsFailure = "unsupported" | "load" | "lost";

export interface EffectsSnapshot {
  status: EffectsStatus;
  runtime: EffectsRuntime | null;
  reason: EffectsFailure | null;
}

interface LoadedRuntime extends EffectsRuntime {
  dispose(): void;
}

const LOAD_TIMEOUT_MS = 45_000;
/** Keep engines this long after the last effect is removed, so switching is instant. */
const RELEASE_GRACE_MS = 15_000;
const IDLE: EffectsSnapshot = { status: "idle", runtime: null, reason: null };

let snapshot: EffectsSnapshot = IDLE;
let holders = 0;
let generation = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function publish(next: EffectsSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

/** Phones, tablets and small laptops get a lighter render path. */
function isLowPower(): boolean {
  if (typeof navigator === "undefined") return false;
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return coarse || cores <= 2 || memory <= 2;
}

/**
 * The no-WebGL runtime: 2D hoods and canvas-filter colour looks. Face
 * tracking still runs (MediaPipe falls back to its CPU delegate).
 */
async function loadLiteRuntime(lowPower: boolean): Promise<LoadedRuntime> {
  const [{ Canvas2DRenderer }, { FaceTracker }] = await Promise.all([import("./fruits-2d"), import("./face-tracker")]);
  let spare: FaceTrackerLike | null = await FaceTracker.create();
  return {
    renderer: new Canvas2DRenderer(),
    lowPower,
    lite: true,
    createTracker: async () => {
      if (spare) {
        const tracker = spare;
        spare = null;
        return tracker;
      }
      return FaceTracker.create();
    },
    dispose() {
      spare?.close();
      spare = null;
    },
  };
}

function prepareWhenIdle(renderer: { prepare(look: LookId): void }, looks: LookId[]) {
  const idle: (cb: () => void) => void =
    typeof requestIdleCallback === "function" ? (cb) => requestIdleCallback(cb, { timeout: 2000 }) : (cb) => setTimeout(cb, 200);
  const next = () => {
    const look = looks.shift();
    if (!look) return;
    renderer.prepare(look);
    idle(next);
  };
  idle(next);
}

async function loadRuntime(onLost: () => void): Promise<LoadedRuntime> {
  const lowPower = isLowPower();
  const [{ CharacterRenderer }, { FaceTracker }] = await Promise.all([
    import("./character-renderer"),
    import("./face-tracker"),
  ]);

  let renderer: ReturnType<typeof CharacterRenderer.create>;
  try {
    renderer = CharacterRenderer.create({ lowPower });
  } catch (error) {
    console.warn("[effects] WebGL unavailable; using lite 2D effects.", error);
    return loadLiteRuntime(lowPower);
  }

  try {
    // Probe: make sure face tracking actually runs here before saying "ready".
    // The probe tracker is handed to the first feed that asks for one.
    let spare: FaceTrackerLike | null = await FaceTracker.create();
    // Build and compile the hoods in idle time after "ready" (one per idle
    // slot), instead of all five up front: the first effect shows sooner and
    // later picks still don't stall. A look picked before then builds on demand.
    prepareWhenIdle(renderer, LOOKS.map((l) => l.id));
    renderer.onLost = onLost;
    return {
      renderer,
      lowPower,
      createTracker: async () => {
        if (spare) {
          const tracker = spare;
          spare = null;
          return tracker;
        }
        return FaceTracker.create();
      },
      dispose() {
        spare?.close();
        spare = null;
        renderer.dispose();
      },
    };
  } catch (error) {
    renderer.dispose();
    throw error;
  }
}

function load() {
  const current = ++generation;
  publish({ status: "loading", runtime: null, reason: null });

  let settled = false;
  const timer = setTimeout(() => {
    if (settled || current !== generation) return;
    settled = true;
    console.warn("[effects] Effects took too long to load.");
    publish({ status: "failed", runtime: null, reason: "load" });
  }, LOAD_TIMEOUT_MS);

  const onLost = () => {
    if (current !== generation || snapshot.status !== "ready") return;
    console.warn("[effects] GPU context lost; switching to lite 2D effects.");
    const lost = snapshot.runtime as LoadedRuntime | null;
    publish({ status: "loading", runtime: null, reason: null });
    lost?.dispose();
    loadLiteRuntime(lost?.lowPower ?? true).then(
      (lite) => {
        if (current !== generation || holders === 0) return lite.dispose();
        publish({ status: "ready", runtime: lite, reason: null });
      },
      () => {
        if (current === generation) publish({ status: "failed", runtime: null, reason: "lost" });
      },
    );
  };

  loadRuntime(onLost).then(
    (runtime) => {
      clearTimeout(timer);
      if (settled || current !== generation || holders === 0) {
        runtime.dispose();
        if (!settled && current === generation) publish(IDLE);
        return;
      }
      settled = true;
      publish({ status: "ready", runtime, reason: null });
    },
    (error: unknown) => {
      clearTimeout(timer);
      if (settled || current !== generation) return;
      settled = true;
      console.warn("[effects] Could not load effects:", error);
      const reason = (error as { reason?: EffectsFailure })?.reason ?? "load";
      publish({ status: "failed", runtime: null, reason });
    },
  );
}

export function acquireEffects(): void {
  holders += 1;
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  if (snapshot.status === "ready" || snapshot.status === "loading") return;
  load(); // also retries after an earlier failure
}

/** Try again after a failure (e.g. the user picks a look again). */
export function retryEffects(): void {
  if (holders > 0 && snapshot.status === "failed") load();
}

export function releaseEffects(): void {
  holders = Math.max(0, holders - 1);
  if (holders > 0) return;
  // A load in flight is cancelled right away; a loaded runtime gets a grace period.
  if (snapshot.status !== "ready") return freeEngines();
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (holders === 0) freeEngines();
  }, RELEASE_GRACE_MS);
}

function freeEngines() {
  const runtime = snapshot.runtime as LoadedRuntime | null;
  generation += 1; // cancels any load in flight
  publish(IDLE);
  runtime?.dispose();
}

export function subscribeEffects(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getEffectsSnapshot = () => snapshot;
export const getServerEffectsSnapshot = () => IDLE;

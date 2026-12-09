import { PersonSegmenter } from "./person-segmenter";

/**
 * A tiny external store that owns the single PersonSegmenter. Components
 * `acquire()` it while they need background removal and `release()` it after;
 * when nobody holds it, the model and its GPU/WASM memory are freed.
 */
export type SegmenterStatus = "idle" | "loading" | "ready" | "failed";

export interface SegmenterSnapshot {
  status: SegmenterStatus;
  segmenter: PersonSegmenter | null;
}

const LOAD_TIMEOUT_MS = 30_000;
const IDLE: SegmenterSnapshot = { status: "idle", segmenter: null };

let snapshot: SegmenterSnapshot = IDLE;
let holders = 0;
let loading = false;
const listeners = new Set<() => void>();

function publish(next: SegmenterSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function load() {
  loading = true;
  publish({ status: "loading", segmenter: null });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    loading = false;
    console.warn("[segmenter] Model took too long to load; using original camera.");
    publish({ status: "failed", segmenter: null });
  }, LOAD_TIMEOUT_MS);

  PersonSegmenter.create().then(
    (segmenter) => {
      clearTimeout(timer);
      if (timedOut || holders === 0) {
        segmenter.close();
        if (!timedOut) {
          loading = false;
          publish(IDLE);
        }
        return;
      }
      loading = false;
      segmenter.onBroken = () => {
        if (snapshot.segmenter !== segmenter) return;
        console.warn("[segmenter] Repeated failures; falling back to original camera.");
        segmenter.close();
        publish({ status: "failed", segmenter: null });
      };
      publish({ status: "ready", segmenter });
    },
    (error: unknown) => {
      clearTimeout(timer);
      if (timedOut) return;
      loading = false;
      console.warn("[segmenter] Could not load background removal:", error);
      publish({ status: "failed", segmenter: null });
    },
  );
}

export function acquireSegmenter(): void {
  holders += 1;
  if (snapshot.status === "ready" || loading) return;
  load(); // also retries after an earlier failure
}

export function releaseSegmenter(): void {
  holders = Math.max(0, holders - 1);
  if (holders === 0 && snapshot.segmenter) {
    snapshot.segmenter.close();
    publish(IDLE);
  }
}

export function subscribeSegmenter(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getSegmenterSnapshot = () => snapshot;
export const getServerSegmenterSnapshot = () => IDLE;

/**
 * Scene-wide quality governor (Phase 4C). Per-stage adaptivity (segmentation
 * rate, tracking rate, overlay render scale) reacts within a second; this
 * watches the *sustained* cost of whole frames, which is what heats a phone,
 * and steps the shared quality level down while it stays high:
 *
 * - 0: full quality.
 * - 1: segmentation and face tracking at most every 2nd new camera frame.
 * - 2: also a smaller working frame (640 px) for every feed.
 *
 * It steps back up only after a long calm stretch (hysteresis), so a phone
 * that has cooled down recovers without flapping between levels.
 */

export type QualityLevel = 0 | 1 | 2;

/** Sustained per-frame work (ms) that counts as "too hot" / "calm". */
const HOT_WORK_MS = 22;
const CALM_WORK_MS = 11;
/** A frame interval this long (under ~25 fps) also counts as too hot. */
const HOT_INTERVAL_MS = 40;
/** How long a condition must hold before the level changes. */
const DOWNGRADE_AFTER_MS = 4000;
const UPGRADE_AFTER_MS = 12000;
/** Weight of the newest sample in the moving averages. */
const EMA = 0.05;
/** Ignore gaps (hidden tab, breakpoints, slow first frames). */
const MAX_INTERVAL_MS = 250;

export class QualityGovernor {
  level: QualityLevel;
  private workMs = 0;
  private intervalMs = 0;
  private lastAt = 0;
  private hotSince: number | null = null;
  private calmSince: number | null = null;

  constructor(initial: QualityLevel = 0) {
    this.level = initial;
  }

  /** Record one rendered frame: `workMs` spent on it, at time `now`. Returns the level to use. */
  sample(workMs: number, now: number): QualityLevel {
    const interval = this.lastAt ? now - this.lastAt : 0;
    this.lastAt = now;
    if (interval <= 0 || interval > MAX_INTERVAL_MS) return this.level;
    this.workMs = this.workMs === 0 ? workMs : this.workMs + (workMs - this.workMs) * EMA;
    this.intervalMs = this.intervalMs === 0 ? interval : this.intervalMs + (interval - this.intervalMs) * EMA;

    const hot = this.workMs > HOT_WORK_MS || this.intervalMs > HOT_INTERVAL_MS;
    const calm = this.workMs < CALM_WORK_MS && this.intervalMs < HOT_INTERVAL_MS * 0.6;
    this.hotSince = hot ? (this.hotSince ?? now) : null;
    this.calmSince = calm ? (this.calmSince ?? now) : null;

    if (this.hotSince !== null && now - this.hotSince >= DOWNGRADE_AFTER_MS && this.level < 2) {
      this.level = (this.level + 1) as QualityLevel;
      this.hotSince = now; // judge the new level afresh
    } else if (this.calmSince !== null && now - this.calmSince >= UPGRADE_AFTER_MS && this.level > 0) {
      this.level = (this.level - 1) as QualityLevel;
      this.calmSince = now;
    }
    return this.level;
  }

  /** Smoothed values, for diagnostics. */
  get stats() {
    return { level: this.level, workMs: this.workMs, intervalMs: this.intervalMs };
  }
}

/** Phones and other coarse-pointer devices start one level down to stay cool. */
export function initialQualityLevel(): QualityLevel {
  if (typeof matchMedia === "undefined") return 0;
  return matchMedia("(pointer: coarse)").matches ? 1 : 0;
}

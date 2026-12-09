/**
 * Face pose maths for AR effects. Pure functions and small classes with no
 * DOM or WebGL, so they are unit-tested in Node.
 *
 * Coordinate spaces
 * - Frame space: pixels of the (already mirrored) frame the effect is drawn
 *   on. x right, y down. Tracking runs on that same frame, so mirroring is
 *   handled for free: whatever the person sees, the effect follows.
 * - View space: x right, y up, z towards the viewer (the space of an
 *   orthographic camera looking down -z, and of MediaPipe's facial
 *   transformation matrix). A face looking straight at the camera has the
 *   identity rotation.
 */

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

/** Quaternion [x, y, z, w]. */
export type Quat = [number, number, number, number];

export interface FacePose {
  /** Anchor between the cheekbones, in frame pixels. */
  x: number;
  y: number;
  /** Cheek-to-cheek face width in frame pixels (3D, so it ignores head turns). */
  size: number;
  /** Head rotation in view space. */
  rotation: Quat;
}

export interface FaceObservation {
  pose: FacePose;
  /** Face outline (forehead → cheek → chin → cheek), x/y pairs in frame pixels. */
  oval: Float32Array;
  /** Feature points (see `FEATURES`), x/y pairs in frame pixels. */
  features: Float32Array;
}

/**
 * Face Mesh landmarks that 2D accessories anchor to. "A"/"B" are the two
 * sides of the face as they appear in the frame (not the person's left/right).
 */
export const FEATURES = {
  eyeOuterA: 33,
  eyeInnerA: 133,
  eyeTopA: 159,
  eyeBottomA: 145,
  eyeOuterB: 263,
  eyeInnerB: 362,
  eyeTopB: 386,
  eyeBottomB: 374,
  browA: 105,
  browB: 334,
  noseTip: 1,
  noseBottom: 2,
  philtrum: 164,
  lipTop: 0,
  lipBottom: 17,
  mouthA: 61,
  mouthB: 291,
  cheekA: 205,
  cheekB: 425,
  forehead: 10,
  chin: 152,
} as const;

export type FeatureName = keyof typeof FEATURES;
const FEATURE_LIST = Object.values(FEATURES);
/** Position of each feature in `FaceObservation.features` (pair index). */
export const FEATURE_INDEX = Object.fromEntries(Object.keys(FEATURES).map((k, i) => [k, i])) as Record<FeatureName, number>;

/** A feature point in frame pixels. */
export function featurePoint(face: FaceObservation, name: FeatureName): [number, number] {
  const i = FEATURE_INDEX[name] * 2;
  return [face.features[i], face.features[i + 1]];
}

/** MediaPipe Face Mesh indices around the face outline, in order. */
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149,
  150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;

/** Face Mesh landmarks used for the anchor, scale and fallback rotation. */
export const LM = {
  cheekLeft: 234, // image-left side of the face contour
  cheekRight: 454, // image-right side
  forehead: 10,
  chin: 152,
  noseTip: 1,
} as const;

/** A landmark array must have at least the 468 Face Mesh points. */
export const MIN_LANDMARKS = 468;

type Vec3 = [number, number, number];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
function norm(a: Vec3): Vec3 | null {
  const l = len(a);
  return l > 1e-9 && Number.isFinite(l) ? [a[0] / l, a[1] / l, a[2] / l] : null;
}

/** Normalized landmark → view space, in frame pixels (z uses the width scale, per MediaPipe). */
function toView(l: Landmark, width: number, height: number): Vec3 {
  return [l.x * width, -l.y * height, -l.z * width];
}

/** Rotation matrix given by its three columns (axes) → quaternion. */
export function quatFromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const [m00, m10, m20] = x;
  const [m01, m11, m21] = y;
  const [m02, m12, m22] = z;
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return normalizeQuat(q);
}

export function normalizeQuat(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Rotate a vector by a quaternion (used by tests and for sanity checks). */
export function rotateVec(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const u: Vec3 = [x, y, z];
  const uv = cross(u, v);
  const uuv = cross(u, uv);
  return [v[0] + 2 * (w * uv[0] + uuv[0]), v[1] + 2 * (w * uv[1] + uuv[1]), v[2] + 2 * (w * uv[2] + uuv[2])];
}

/**
 * Rotation part of MediaPipe's facial transformation matrix (4×4, column
 * major, possibly scaled). Returns null for anything that isn't a proper
 * rotation, so a bad matrix can never mirror or skew an effect.
 */
export function rotationFromMatrix(data: ArrayLike<number> | null | undefined): Quat | null {
  if (!data || data.length < 16) return null;
  const c0: Vec3 = [data[0], data[1], data[2]];
  const c1: Vec3 = [data[4], data[5], data[6]];
  const c2: Vec3 = [data[8], data[9], data[10]];
  const x = norm(c0);
  if (!x) return null;
  const y = norm(sub(c1, [x[0] * dot(x, c1), x[1] * dot(x, c1), x[2] * dot(x, c1)]));
  if (!y) return null;
  const z = cross(x, y);
  if (dot(z, c2) <= 0) return null; // reflection, not a rotation
  return quatFromAxes(x, y, z);
}

/** Fallback rotation from the face outline when no matrix is available. */
export function rotationFromLandmarks(landmarks: readonly Landmark[], width: number, height: number): Quat | null {
  const right = sub(toView(landmarks[LM.cheekRight], width, height), toView(landmarks[LM.cheekLeft], width, height));
  const up = sub(toView(landmarks[LM.forehead], width, height), toView(landmarks[LM.chin], width, height));
  const x = norm(right);
  if (!x) return null;
  const y = norm(sub(up, [x[0] * dot(x, up), x[1] * dot(x, up), x[2] * dot(x, up)]));
  if (!y) return null;
  return quatFromAxes(x, y, cross(x, y));
}

/**
 * Turn one tracking result into a pose and face outline in frame pixels.
 * Returns null for incomplete or degenerate input (e.g. a face at the very
 * edge collapsing to a point).
 */
export function observeFace(
  landmarks: readonly Landmark[] | null | undefined,
  matrix: ArrayLike<number> | null | undefined,
  width: number,
  height: number,
): FaceObservation | null {
  if (!landmarks || landmarks.length < MIN_LANDMARKS || width <= 0 || height <= 0) return null;
  const a = landmarks[LM.cheekLeft];
  const b = landmarks[LM.cheekRight];
  const size = len(sub(toView(b, width, height), toView(a, width, height)));
  if (!(size > 2)) return null;

  const rotation = rotationFromMatrix(matrix) ?? rotationFromLandmarks(landmarks, width, height);
  if (!rotation) return null;

  const oval = new Float32Array(FACE_OVAL.length * 2);
  FACE_OVAL.forEach((index, i) => {
    oval[i * 2] = landmarks[index].x * width;
    oval[i * 2 + 1] = landmarks[index].y * height;
  });

  const features = new Float32Array(FEATURE_LIST.length * 2);
  FEATURE_LIST.forEach((index, i) => {
    features[i * 2] = landmarks[index].x * width;
    features[i * 2 + 1] = landmarks[index].y * height;
  });

  return {
    pose: { x: ((a.x + b.x) / 2) * width, y: ((a.y + b.y) / 2) * height, size, rotation },
    oval,
    features,
  };
}

/**
 * Grow (or shrink) an outline around its centroid, separately in x and y.
 * Used to open the face window a little wider than the skin outline.
 */
export function expandOutline(points: Float32Array, sx: number, sy: number, out = new Float32Array(points.length)): Float32Array {
  const n = points.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += points[i * 2];
    cy += points[i * 2 + 1];
  }
  cx /= n;
  cy /= n;
  for (let i = 0; i < n; i++) {
    out[i * 2] = cx + (points[i * 2] - cx) * sx;
    out[i * 2 + 1] = cy + (points[i * 2 + 1] - cy) * sy;
  }
  return out;
}

// --------------------------------------------------------------- smoothing

/**
 * One Euro filter (Casiez et al. 2012): heavy smoothing while still (no
 * jitter while talking), light smoothing during fast moves (no lag).
 */
export class OneEuroFilter {
  private value: number | null = null;
  private derivative = 0;
  private lastT = 0;
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  constructor(minCutoff: number, beta: number, dCutoff = 1) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /** `t` in milliseconds. */
  filter(x: number, t: number): number {
    if (this.value === null) {
      this.value = x;
      this.lastT = t;
      return x;
    }
    const dt = Math.max(1e-3, (t - this.lastT) / 1000);
    this.lastT = t;
    const dx = (x - this.value) / dt;
    this.derivative += OneEuroFilter.alpha(this.dCutoff, dt) * (dx - this.derivative);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.derivative);
    this.value += OneEuroFilter.alpha(cutoff, dt) * (x - this.value);
    return this.value;
  }

  reset(): void {
    this.value = null;
    this.derivative = 0;
  }
}

/**
 * Smooths whole observations. Values are filtered in face-width units so the
 * same settings behave the same for a face near or far from the camera.
 */
export class FaceSmoother {
  private readonly pos = [new OneEuroFilter(1.4, 2.5), new OneEuroFilter(1.4, 2.5)];
  private readonly size = new OneEuroFilter(0.9, 0.6);
  private readonly rot = [0, 1, 2, 3].map(() => new OneEuroFilter(1.6, 1.2));
  private oval: OneEuroFilter[] = [];
  private features: OneEuroFilter[] = [];
  private lastQuat: Quat | null = null;
  private scale = 1;

  update(observation: FaceObservation, t: number): FaceObservation {
    const { pose, oval, features } = observation;
    // Fix the unit at the first sample (and after resets) so it can't drift.
    if (this.lastQuat === null) this.scale = Math.max(1, pose.size);
    const k = this.scale;

    let q = pose.rotation;
    // q and -q are the same rotation; keep the sign continuous for filtering.
    if (this.lastQuat && q[0] * this.lastQuat[0] + q[1] * this.lastQuat[1] + q[2] * this.lastQuat[2] + q[3] * this.lastQuat[3] < 0) {
      q = [-q[0], -q[1], -q[2], -q[3]];
    }
    this.lastQuat = q;

    if (this.oval.length !== oval.length) this.oval = Array.from(oval, () => new OneEuroFilter(1.8, 3));
    const smoothedOval = new Float32Array(oval.length);
    for (let i = 0; i < oval.length; i++) smoothedOval[i] = this.oval[i].filter(oval[i] / k, t) * k;
    if (this.features.length !== features.length) this.features = Array.from(features, () => new OneEuroFilter(1.8, 3));
    const smoothedFeatures = new Float32Array(features.length);
    for (let i = 0; i < features.length; i++) smoothedFeatures[i] = this.features[i].filter(features[i] / k, t) * k;

    return {
      pose: {
        x: this.pos[0].filter(pose.x / k, t) * k,
        y: this.pos[1].filter(pose.y / k, t) * k,
        size: this.size.filter(pose.size / k, t) * k,
        rotation: normalizeQuat([
          this.rot[0].filter(q[0], t),
          this.rot[1].filter(q[1], t),
          this.rot[2].filter(q[2], t),
          this.rot[3].filter(q[3], t),
        ]),
      },
      oval: smoothedOval,
      features: smoothedFeatures,
    };
  }

  reset(): void {
    this.pos.forEach((f) => f.reset());
    this.size.reset();
    this.rot.forEach((f) => f.reset());
    this.oval.forEach((f) => f.reset());
    this.features.forEach((f) => f.reset());
    this.lastQuat = null;
  }
}

// --------------------------------------------------------------- tracking loss

export interface PresenceTiming {
  /** Keep the effect at the last pose this long after losing the face. */
  holdMs: number;
  fadeOutMs: number;
  fadeInMs: number;
  /** After a gap this long, snap to the new pose instead of gliding from the old one. */
  resetAfterMs: number;
}

export const DEFAULT_PRESENCE: PresenceTiming = { holdMs: 450, fadeOutMs: 350, fadeInMs: 200, resetAfterMs: 700 };

/**
 * Handles short tracking dropouts (a hand over the face, a quick turn) by
 * holding the last pose, then fading out; fades back in on reacquisition.
 */
export class FacePresence {
  private lastSeen: number | null = null;
  private streakStart = 0;
  private readonly timing: PresenceTiming;

  constructor(timing: PresenceTiming = DEFAULT_PRESENCE) {
    this.timing = timing;
  }

  /** Record a detection; returns true if smoothing should restart from scratch. */
  seen(t: number): boolean {
    const reset = this.lastSeen === null || t - this.lastSeen > this.timing.resetAfterMs;
    if (reset) this.streakStart = t;
    this.lastSeen = t;
    return reset;
  }

  /** Opacity of the effect at time t, 0..1. */
  alpha(t: number): number {
    if (this.lastSeen === null) return 0;
    const gap = t - this.lastSeen;
    const out = gap <= this.timing.holdMs ? 1 : Math.max(0, 1 - (gap - this.timing.holdMs) / this.timing.fadeOutMs);
    const into = Math.min(1, Math.max(0, (t - this.streakStart) / this.timing.fadeInMs));
    return Math.min(out, into);
  }

  reset(): void {
    this.lastSeen = null;
  }
}

// --------------------------------------------------------------- secondary motion

/**
 * A soft spring that makes leaves/ears lag behind quick head movements and
 * settle with a little bounce. Angles in radians, in the effect's own frame.
 */
export class Wobble {
  /** Roll (sway left/right) and pitch (nod) of the top decoration. */
  roll = 0;
  pitch = 0;
  private vRoll = 0;
  private vPitch = 0;
  private last: { t: number; x: number; y: number } | null = null;

  static readonly MAX = 0.32;

  step(t: number, x: number, y: number, size: number): { roll: number; pitch: number } {
    const last = this.last;
    this.last = { t, x, y };
    if (!last || t - last.t > 250 || size <= 0) return { roll: this.roll, pitch: this.pitch };
    const dt = Math.max(1e-3, (t - last.t) / 1000);
    // Head velocity in face widths per second (frame y is down).
    const vx = (x - last.x) / size / dt;
    const vy = (y - last.y) / size / dt;
    const clamp = (v: number) => Math.max(-Wobble.MAX, Math.min(Wobble.MAX, v));
    const targetRoll = clamp(vx * 0.1); // moving right → top leans left (positive roll)
    const targetPitch = clamp(-vy * 0.06);

    // Semi-implicit Euler in small sub-steps for stability.
    const k = 70;
    const c = 7;
    let remaining = Math.min(dt, 0.25);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 120);
      this.vRoll += (k * (targetRoll - this.roll) - c * this.vRoll) * h;
      this.vPitch += (k * (targetPitch - this.pitch) - c * this.vPitch) * h;
      this.roll = clamp(this.roll + this.vRoll * h);
      this.pitch = clamp(this.pitch + this.vPitch * h);
      remaining -= h;
    }
    return { roll: this.roll, pitch: this.pitch };
  }

  reset(): void {
    this.roll = this.pitch = this.vRoll = this.vPitch = 0;
    this.last = null;
  }
}

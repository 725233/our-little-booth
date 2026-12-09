// Phase 4A: effect selection sync and face-pose maths. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  characterOf,
  EFFECTS,
  hasActiveEffect,
  hasGrade,
  LOOKS,
  NO_EFFECT,
  normalizeEffect,
  overlaysOf,
  sameEffect,
  setBeauty,
  setColor,
  toggleItem,
} from "../lib/effects/catalog.ts";
import { gradeUniforms } from "../lib/effects/grade-shader.ts";
import {
  FACE_OVAL,
  FacePresence,
  FaceSmoother,
  type Landmark,
  observeFace,
  OneEuroFilter,
  type Quat,
  rotateVec,
  rotationFromLandmarks,
  rotationFromMatrix,
  Wobble,
} from "../lib/effects/face-pose.ts";
import type { PeerMessage } from "../lib/room/protocol.ts";
import { createRoomChannel } from "../lib/room/room-channel.ts";
import {
  INITIAL_ROOM_STATE,
  normalizeRoomState,
  type RoomAction,
  roomReducer,
  type RoomState,
} from "../lib/room/room-state.ts";

// ------------------------------------------------------------ selection + sync

const sel = (...items: string[]) => normalizeEffect({ items });
const STRAWBERRY = sel("strawberry");

test("effect selections are validated: unknown or malformed effects become 'none'", () => {
  assert.deepEqual(normalizeEffect({ look: "strawberry" }).items, ["strawberry"], "Phase 4A shape still understood");
  for (const bad of [null, undefined, 42, "strawberry", { look: "dragonfruit" }, { look: 7 }, {}, { items: "bunny" }, { items: [{}] }]) {
    assert.deepEqual(normalizeEffect(bad), NO_EFFECT);
  }
  assert.ok(LOOKS.some((l) => l.id === "strawberry"));
  assert.equal(hasActiveEffect(NO_EFFECT), false);
  // Hostile sizes and values are bounded and clamped.
  const flood = normalizeEffect({ items: Array(10_000).fill("crown"), color: "neon", colorAmount: 99, beauty: { smooth: -3, glow: "x", warm: 0.333 } });
  assert.deepEqual(flood.items, ["crown"]);
  assert.equal(flood.color, null);
  assert.equal(flood.colorAmount, 1);
  assert.deepEqual(flood.beauty, { smooth: 0, glow: 0, warm: 0.33 });
});

test("Phase 4B catalog: every requested effect exists in the right category", () => {
  const byCategory = (c: string) => EFFECTS.filter((e) => e.category === c).map((e) => e.id).sort();
  assert.deepEqual(byCategory("fruit"), ["avocado", "banana", "blueberry", "peach", "strawberry"]);
  assert.deepEqual(byCategory("animal"), ["bear", "bunny", "cat", "puppy"]);
  assert.deepEqual(byCategory("romantic"), ["blush", "heart-crown", "hearts", "ribbons", "sparkles"]);
  assert.deepEqual(byCategory("accessory"), ["crown", "moustache", "round-glasses", "sunglasses"]);
  assert.ok(LOOKS.every((l) => l.kind === "character" && l.category === "fruit"));
});

test("compatible effects combine; one item per spot; hoods hide hair accessories", () => {
  let s = toggleItem(toggleItem(toggleItem(NO_EFFECT, "bunny"), "sunglasses"), "hearts");
  assert.deepEqual(s.items, ["bunny", "hearts", "sunglasses"]);
  s = toggleItem(s, "round-glasses"); // same spot: replaces the sunglasses
  assert.deepEqual(s.items, ["bunny", "hearts", "round-glasses"]);
  s = toggleItem(s, "strawberry"); // a fruit replaces the ears (both are head pieces)
  assert.deepEqual(s.items, ["strawberry", "hearts", "round-glasses"]);
  assert.equal(characterOf(s), "strawberry");
  assert.deepEqual(overlaysOf(s), ["hearts", "round-glasses"]);
  s = toggleItem(toggleItem(s, "blush"), "sparkles");
  s = toggleItem(s, "ribbons"); // ribbons need hair: the fruit hood goes
  assert.deepEqual(s.items, ["hearts", "blush", "sparkles", "ribbons", "round-glasses"]);
  assert.equal(characterOf(s), null);
  s = toggleItem(s, "hearts"); // tapping again removes
  assert.ok(!s.items.includes("hearts"));
  // A tampered combination from the wire is resolved the same way.
  assert.deepEqual(sel("sunglasses", "round-glasses", "ribbons", "peach").items, ["peach", "round-glasses"]);
});

test("colour and beauty settings are part of the selection and compare by value", () => {
  const graded = setBeauty(setColor(STRAWBERRY, "film"), "smooth", 0.6);
  assert.ok(hasGrade(graded) && !hasGrade(STRAWBERRY));
  assert.ok(sameEffect(graded, normalizeEffect(JSON.parse(JSON.stringify(graded)))), "survives the wire");
  assert.ok(!sameEffect(graded, setBeauty(graded, "smooth", 0.65)));
  assert.ok(hasActiveEffect(setColor(NO_EFFECT, "mono")), "colour alone is an effect");
});

test("live colour looks use the studio filter values, scaled by strength", () => {
  const none = gradeUniforms(NO_EFFECT, { face: null, vignette: true });
  assert.deepEqual([none.uContrast, none.uSaturation, none.uFade, none.uSepia], [1, 1, 0, 0]);
  const mono = gradeUniforms(setColor(NO_EFFECT, "mono"), { face: null, vignette: true });
  assert.equal(mono.uSaturation, 0);
  const half = gradeUniforms({ ...setColor(NO_EFFECT, "vintage"), colorAmount: 0.5 }, { face: null, vignette: false });
  assert.equal(half.uSepia, 0.45 * 0.5);
  assert.equal(half.uVignette, 0, "no vignette on overlays");
  const smooth = setBeauty(NO_EFFECT, "smooth", 0.8);
  assert.equal(gradeUniforms(smooth, { face: null, vignette: true }).uSmooth, 0, "no face, no smoothing");
});

test("set-effect changes only that participant's look, and both devices converge", () => {
  const action: RoomAction = { type: "set-effect", slot: "right", effect: STRAWBERRY };
  // The same action is applied locally and on the partner's device.
  const mine = roomReducer(INITIAL_ROOM_STATE, action);
  const theirs = roomReducer(INITIAL_ROOM_STATE, action);
  assert.deepEqual(mine, theirs);
  assert.deepEqual(mine.effects, { left: NO_EFFECT, right: STRAWBERRY });
  assert.equal(mine.rev, INITIAL_ROOM_STATE.rev + 1);
  // Both can wear it at once.
  const both = roomReducer(mine, { type: "set-effect", slot: "left", effect: STRAWBERRY });
  assert.deepEqual(both.effects, { left: STRAWBERRY, right: STRAWBERRY });
  // A malformed effect from the wire is stored as "none", never as garbage.
  const bad = roomReducer(both, { type: "set-effect", slot: "left", effect: { look: "<script>" } as never });
  assert.deepEqual(bad.effects.left, NO_EFFECT);
});

test("room-sync from an older booth (no effects field) is adopted safely", () => {
  const legacy = { background: { kind: "original" }, layouts: INITIAL_ROOM_STATE.layouts, rev: 9 } as unknown as RoomState;
  const adopted = normalizeRoomState(legacy);
  assert.deepEqual(adopted.effects, { left: NO_EFFECT, right: NO_EFFECT });
  assert.equal(adopted.rev, 9);
  const tampered = normalizeRoomState({ ...INITIAL_ROOM_STATE, effects: { left: { look: "nope" }, right: null } } as never);
  assert.deepEqual(tampered.effects, { left: NO_EFFECT, right: NO_EFFECT });
});

test("an unknown action (newer app version) leaves the state untouched", () => {
  const state = roomReducer(INITIAL_ROOM_STATE, { type: "set-glitter" } as unknown as RoomAction);
  assert.equal(state, INITIAL_ROOM_STATE);
});

test("each person controls their own effect: the partner cannot change ours", () => {
  const listeners = new Set<(m: PeerMessage) => void>();
  const sent: PeerMessage[] = [];
  const connection = {
    send: (m: PeerMessage) => sent.push(m),
    onMessage(listener: (m: PeerMessage) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const deliver = (m: PeerMessage) => listeners.forEach((l) => l(m));

  const channel = createRoomChannel(connection, "left");
  const received: RoomAction[] = [];
  channel.subscribe((a) => received.push(a));

  deliver({ t: "room-action", action: { type: "set-effect", slot: "left", effect: STRAWBERRY } });
  deliver({ t: "room-action", action: { type: "set-effect", slot: "right", effect: STRAWBERRY } });
  assert.deepEqual(received, [{ type: "set-effect", slot: "right", effect: STRAWBERRY }]);

  // Our own selection goes out immediately (not coalesced like drags).
  channel.send({ type: "set-effect", slot: "left", effect: STRAWBERRY });
  assert.deepEqual(sent, [{ t: "room-action", action: { type: "set-effect", slot: "left", effect: STRAWBERRY } }]);
});

// ------------------------------------------------------------ pose maths

type V3 = [number, number, number];
const approx = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps;
function assertVec(actual: V3, expected: V3, eps = 1e-3) {
  assert.ok(
    actual.every((v, i) => approx(v, expected[i], eps)),
    `expected ${expected.map((n) => n.toFixed(3))} got ${actual.map((n) => n.toFixed(3))}`,
  );
}

/** A toy face in view space (x right, y up, z toward the viewer), face-width units. */
const FACE_POINTS: Record<number, V3> = {
  234: [-0.5, 0, 0], // image-left cheek
  454: [0.5, 0, 0], // image-right cheek
  10: [0, 0.6, 0.05], // forehead
  152: [0, -0.75, 0.05], // chin
  1: [0, -0.15, 0.45], // nose tip
};

/** Project the toy face (rotated by yaw) into a W×H frame as MediaPipe would. */
function landmarksFor(yaw: number, width = 640, height = 480, faceWidthPx = 160): Landmark[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lm: Landmark[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const place = (p: V3) => {
    const x = c * p[0] + s * p[2];
    const z = -s * p[0] + c * p[2];
    const X = x * faceWidthPx;
    const Y = p[1] * faceWidthPx;
    const Z = z * faceWidthPx;
    return { x: 0.5 + X / width, y: 0.5 - Y / height, z: -Z / width };
  };
  for (const [index, p] of Object.entries(FACE_POINTS)) lm[Number(index)] = place(p);
  FACE_OVAL.forEach((index, i) => {
    if (FACE_POINTS[index]) return;
    const a = (i / FACE_OVAL.length) * Math.PI * 2;
    lm[index] = place([0.5 * Math.sin(a), 0.65 * Math.cos(a), 0]);
  });
  return lm;
}

function yawMatrix(yaw: number, scale = 1): number[] {
  const c = Math.cos(yaw) * scale;
  const s = Math.sin(yaw) * scale;
  // Column-major 4×4, like MediaPipe's facial transformation matrix.
  return [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, 3, -2, -40, 1];
}

test("a face looking straight at the camera has the identity rotation", () => {
  const obs = observeFace(landmarksFor(0), null, 640, 480)!;
  assertVec(rotateVec(obs.pose.rotation, [1, 0, 0]), [1, 0, 0]);
  assertVec(rotateVec(obs.pose.rotation, [0, 1, 0]), [0, 1, 0]);
  assertVec(rotateVec(obs.pose.rotation, [0, 0, 1]), [0, 0, 1]);
  // Anchor between the cheeks, size = cheek-to-cheek width, in frame pixels.
  assert.ok(approx(obs.pose.x, 320, 0.01) && approx(obs.pose.y, 480 / 2, 0.01));
  assert.ok(approx(obs.pose.size, 160, 0.01));
});

test("landmark rotation turns the same way as the head (handedness check)", () => {
  for (const yaw of [-0.6, -0.25, 0.3, 0.7]) {
    const q = rotationFromLandmarks(landmarksFor(yaw), 640, 480)!;
    // The face's forward axis must point where the nose points.
    assertVec(rotateVec(q, [0, 0, 1]), [Math.sin(yaw), 0, Math.cos(yaw)], 1e-2);
  }
});

test("MediaPipe's matrix (column major, scaled, translated) gives the same rotation as the landmarks", () => {
  for (const yaw of [-0.5, 0.4]) {
    const fromMatrix = rotationFromMatrix(yawMatrix(yaw, 1.7))!;
    const fromLandmarks = rotationFromLandmarks(landmarksFor(yaw), 640, 480)!;
    assertVec(rotateVec(fromMatrix, [0, 0, 1]), rotateVec(fromLandmarks, [0, 0, 1]), 1e-2);
    assertVec(rotateVec(fromMatrix, [1, 0, 0]), rotateVec(fromLandmarks, [1, 0, 0]), 1e-2);
  }
});

test("a mirrored or degenerate matrix is rejected (falls back to landmarks), never mirrors the effect", () => {
  const mirrored = yawMatrix(0);
  mirrored[0] = -1; // x axis flipped → reflection
  assert.equal(rotationFromMatrix(mirrored), null);
  assert.equal(rotationFromMatrix(new Array(16).fill(0)), null);
  assert.equal(rotationFromMatrix(null), null);
  const obs = observeFace(landmarksFor(0.3), mirrored, 640, 480)!;
  assertVec(rotateVec(obs.pose.rotation, [0, 0, 1]), [Math.sin(0.3), 0, Math.cos(0.3)], 1e-2);
});

test("pose size ignores head turns (3D width), so the costume doesn't shrink when turning", () => {
  const front = observeFace(landmarksFor(0), null, 640, 480)!;
  const turned = observeFace(landmarksFor(0.6), null, 640, 480)!;
  assert.ok(approx(front.pose.size, turned.pose.size, 0.5));
});

test("incomplete tracking output is ignored instead of drawing garbage", () => {
  assert.equal(observeFace(null, null, 640, 480), null);
  assert.equal(observeFace(landmarksFor(0).slice(0, 100), null, 640, 480), null);
  const collapsed = landmarksFor(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  assert.equal(observeFace(collapsed, null, 640, 480), null);
});

// ------------------------------------------------------------ smoothing + tracking loss

test("One Euro filter removes jitter when still but follows real movement", () => {
  // Same settings and units as FaceSmoother: values in face widths (here 150 px).
  const unit = 150;
  const still = new OneEuroFilter(1.4, 2.5);
  let maxDeviation = 0;
  for (let i = 0; i < 120; i++) {
    const noisy = (100 + (i % 2 === 0 ? 1.5 : -1.5)) / unit; // ±1.5 px landmark jitter while talking
    const out = still.filter(noisy, i * 33) * unit;
    if (i >= 15) maxDeviation = Math.max(maxDeviation, Math.abs(out - 100));
  }
  assert.ok(maxDeviation < 0.6, `jitter should be damped, got ±${maxDeviation.toFixed(2)} px`);

  const moving = new OneEuroFilter(1.4, 2.5);
  let out = 0;
  for (let i = 0; i < 30; i++) out = moving.filter((i < 5 ? 0 : 100) / unit, i * 33) * unit;
  assert.ok(out > 95, `should catch up with a real move within a second, got ${out.toFixed(1)} px`);
});

test("the smoother keeps rotation continuous when the tracker flips the quaternion sign", () => {
  const smoother = new FaceSmoother();
  const base = observeFace(landmarksFor(0.2), null, 640, 480)!;
  const flipped = { ...base, pose: { ...base.pose, rotation: base.pose.rotation.map((v) => -v) as Quat } };
  let last = base;
  for (let i = 0; i < 20; i++) last = smoother.update(i % 2 ? flipped : base, i * 33);
  // q and -q are the same rotation: the result must still be the original one.
  assertVec(rotateVec(last.pose.rotation, [0, 0, 1]), rotateVec(base.pose.rotation, [0, 0, 1]), 1e-3);
});

test("tracking loss: hold the last pose briefly, fade out, then fade back in and snap on return", () => {
  const p = new FacePresence({ holdMs: 400, fadeOutMs: 300, fadeInMs: 200, resetAfterMs: 700 });
  assert.equal(p.alpha(0), 0);
  assert.equal(p.seen(0), true); // first sighting starts fresh
  assert.ok(approx(p.alpha(100), 0.5)); // fading in
  p.seen(300);
  assert.equal(p.alpha(300), 1);
  assert.equal(p.alpha(650), 1); // a hand over the face: still held
  assert.ok(approx(p.alpha(850), 0.5)); // fading out
  assert.equal(p.alpha(1100), 0); // gone
  assert.equal(p.seen(1200), true); // back after a long gap: snap, don't glide
  assert.equal(p.seen(1300), false);
});

test("leaf wobble lags fast moves, stays bounded and settles back", () => {
  const w = new Wobble();
  let t = 0;
  let peak = 0;
  for (let i = 0; i < 10; i++) {
    t += 33;
    peak = Math.max(peak, Math.abs(w.step(t, 100 + i * 40, 200, 150).roll));
  }
  assert.ok(peak > 0.02 && peak <= Wobble.MAX);
  for (let i = 0; i < 90; i++) {
    t += 33;
    w.step(t, 500, 200, 150); // head stopped
  }
  assert.ok(Math.abs(w.roll) < 0.01, `should settle, got ${w.roll}`);
});

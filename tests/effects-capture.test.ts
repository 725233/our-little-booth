// Phase 4A: effects in the real frame pipeline and in captured photos.
// Runs the actual VideoFeed, FaceEffectLayer and composeShot against fake
// canvases that record *what* was drawn (not pixels). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

// ------------------------------------------------------------ fake canvas

/** Content labels that are opaque: drawing them over the whole canvas replaces it. */
const OPAQUE = new Set(["video"]);

class FakeCanvas {
  width = 300;
  height = 150;
  /** What has been drawn into this canvas, in order. */
  content: string[] = [];
  private readonly ctx = fakeContext(this);
  getContext(kind: string) {
    return kind === "2d" ? this.ctx : null;
  }
}

function contentOf(source: unknown): string[] {
  if (source instanceof FakeCanvas) return source.content;
  return [(source as { label?: string }).label ?? "image"];
}

function fakeContext(canvas: FakeCanvas) {
  const target: Record<string, unknown> = {
    canvas,
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    drawImage(this: { globalCompositeOperation: string }, source: unknown, ...args: number[]) {
      const src = contentOf(source);
      const op = this.globalCompositeOperation;
      // Destination size is the last two numbers (or the source size).
      const [dw, dh] = args.length >= 4 ? args.slice(-2) : [canvas.width, canvas.height];
      const covers = dw >= canvas.width && dh >= canvas.height;
      // A masked (cut-out) canvas has transparent pixels, so it never replaces.
      const opaque = OPAQUE.has(src[0]) && !src.some((c) => c.startsWith("mask("));
      if (op === "copy" || (op === "source-over" && covers && opaque)) canvas.content = [...src];
      else if (op === "destination-in") canvas.content.push(`mask(${src.join("+")})`);
      else if (op === "destination-out") canvas.content.push("face-window");
      else canvas.content.push(...src);
    },
    clearRect(x: number, y: number, w: number, h: number) {
      if (x <= 0 && y <= 0 && w >= canvas.width && h >= canvas.height) canvas.content = [];
    },
    fillRect() {
      canvas.content.push("fill");
    },
    fill() {
      canvas.content.push("fill");
    },
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {
      canvas.content = ["person-mask"];
    },
  };
  return new Proxy(target, {
    // Anything else is a no-op (gradients get a no-op addColorStop).
    get: (t, p: string) => (p in t ? t[p] : () => ({ addColorStop() {} })),
    set: (t, p: string, v) => {
      t[p] = v;
      return true;
    },
  });
}

(globalThis as { document?: unknown }).document = {
  createElement: (tag: string) => {
    assert.equal(tag, "canvas");
    return new FakeCanvas();
  },
};

const { VideoFeed } = await import("../lib/scene/video-feed.ts");
const { captureParticipant, composeScene, composeShot, sanitizeContent } = await import("../lib/scene/compositor.ts");
const { FACE_OVAL } = await import("../lib/effects/face-pose.ts");
const { normalizeEffect, setColor, toggleItem, EFFECTS } = await import("../lib/effects/catalog.ts");
const STRAWBERRY = normalizeEffect({ items: ["strawberry"] });
type Runtime = import("../lib/effects/runtime.ts").EffectsRuntime;
type Segmenter = import("../lib/segmentation/person-segmenter.ts").PersonSegmenter;

// ------------------------------------------------------------ fakes

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const count = (list: string[], label: string) => list.filter((x) => x === label).length;

function faceLandmarks() {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.45, z: 0 }));
  lm[234] = { x: 0.4, y: 0.45, z: 0 };
  lm[454] = { x: 0.6, y: 0.45, z: 0 };
  lm[10] = { x: 0.5, y: 0.3, z: 0 };
  lm[152] = { x: 0.5, y: 0.65, z: 0 };
  FACE_OVAL.forEach((index, i) => {
    if (index === 234 || index === 454 || index === 10 || index === 152) return;
    const a = (i / FACE_OVAL.length) * Math.PI * 2;
    lm[index] = { x: 0.5 + 0.1 * Math.sin(a), y: 0.47 - 0.17 * Math.cos(a), z: 0 };
  });
  return lm;
}

function fakeRuntime() {
  const strawberry = new FakeCanvas();
  strawberry.content = ["strawberry"];
  const log = { trackerInputs: [] as string[][], renders: 0, syncs: 0, grades: 0, trackers: 0, faceVisible: true };
  const runtime: Runtime = {
    lowPower: false,
    renderer: {
      // Like the real renderer: a same-size image of the graded source.
      grade(source) {
        log.grades += 1;
        const out = new FakeCanvas();
        out.width = source.width;
        out.height = source.height;
        out.content = [...(source as unknown as FakeCanvas).content, "graded"];
        return { source: out as unknown as HTMLCanvasElement, sx: 0, sy: 0, sw: out.width, sh: out.height, x: 0, y: 0, width: out.width, height: out.height };
      },
      // Like the real renderer: a rect hugging the character, which may
      // reach past the frame (here: well above the head).
      render(_look, pose, _motion, { scale, sync }) {
        log.renders += 1;
        if (sync) log.syncs += 1;
        const x = Math.floor(pose.x - pose.size);
        const y = Math.floor(pose.y - pose.size * 2.2);
        const width = Math.ceil(pose.size * 2);
        const height = Math.ceil(pose.size * 3.2);
        const sw = Math.round(width * scale);
        const sh = Math.round(height * scale);
        return { source: strawberry as unknown as HTMLCanvasElement, sx: 0, sy: 0, sw, sh, x, y, width, height };
      },
    },
    createTracker: async () => (log.trackers++, {
      detect(input) {
        log.trackerInputs.push([...(input as unknown as FakeCanvas).content]);
        return { landmarks: log.faceVisible ? faceLandmarks() : null, matrix: null };
      },
      close() {},
    }),
  };
  return { runtime, log };
}

function fakeSegmenter() {
  const inputs: string[][] = [];
  const segmenter = {
    segment(input: FakeCanvas) {
      inputs.push([...input.content]);
      return { data: new Float32Array(256 * 192).fill(1), width: 256, height: 192 };
    },
  } as unknown as Segmenter;
  return { segmenter, inputs };
}

const video = { readyState: 4, videoWidth: 640, videoHeight: 480, label: "video" } as unknown as HTMLVideoElement;

/** Run frames until the effect has faded in (tracker start + fade-in). */
async function warmUp(feed: InstanceType<typeof VideoFeed>, options: Parameters<InstanceType<typeof VideoFeed>["update"]>[0]) {
  feed.update(options); // requests a tracker
  await sleep(0);
  feed.update(options); // first detection
  await sleep(260); // > fade-in
  feed.update(options);
}

// ------------------------------------------------------------ tests

test("the strawberry is drawn once on the frame and travels beside the cutout, never cut by segmentation", async () => {
  const { runtime, log } = fakeRuntime();
  const seg = fakeSegmenter();
  const feed = new VideoFeed(() => video);
  const options = { segmenter: seg.segmenter, mirror: true, effect: STRAWBERRY, effects: runtime };
  await warmUp(feed, options);

  const layer = feed.layer()!;
  const frame = (layer.frame as unknown as FakeCanvas).content;
  const cutout = (layer.cutout as unknown as FakeCanvas).content;
  const overlay = (layer.overlay!.canvas as unknown as FakeCanvas).content;

  assert.equal(frame[0], "video");
  assert.equal(count(frame, "strawberry"), 1, `frame: ${frame}`);
  // The cutout is the masked person only; the costume is drawn over it by
  // the compositor, so neither the silhouette nor the frame edge can clip it.
  assert.deepEqual(cutout, ["video", "mask(person-mask)"], `cutout: ${cutout}`);
  assert.equal(count(overlay, "strawberry"), 1, `overlay: ${overlay}`);
  assert.ok(overlay.includes("face-window"), `overlay: ${overlay}`);
  assert.ok(layer.overlay!.y < 0, "the costume reaches above the camera frame (headroom)");
  // Segmentation and face tracking only ever see the clean camera image.
  assert.ok(seg.inputs.length > 0 && seg.inputs.every((c) => c.join() === "video"), `seg: ${seg.inputs}`);
  assert.ok(log.trackerInputs.length > 0 && log.trackerInputs.every((c) => c.join() === "video"), `tracker: ${log.trackerInputs}`);

  // More frames never stack effects.
  for (let i = 0; i < 5; i++) feed.update(options);
  assert.equal(count((layer.frame as unknown as FakeCanvas).content, "strawberry"), 1);
  feed.dispose();
});

test("without an effect (or before engines load) the feed is exactly the camera, as before Phase 4", async () => {
  const { runtime } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  feed.update({ segmenter: null, mirror: true, effect: null, effects: runtime });
  assert.deepEqual((feed.layer()!.frame as unknown as FakeCanvas).content, ["video"]);
  feed.update({ segmenter: null, mirror: true, effect: STRAWBERRY, effects: null }); // engines still loading
  assert.deepEqual((feed.layer()!.frame as unknown as FakeCanvas).content, ["video"]);
  // Pre-Phase-4 callers that pass no effect options at all.
  feed.update({ segmenter: null, mirror: false });
  assert.deepEqual((feed.layer()!.frame as unknown as FakeCanvas).content, ["video"]);
  feed.dispose();
});

test("removing the effect takes it off on the very next frame", async () => {
  const { runtime } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  await warmUp(feed, { segmenter: null, mirror: true, effect: STRAWBERRY, effects: runtime });
  assert.equal(count((feed.layer()!.frame as unknown as FakeCanvas).content, "strawberry"), 1);
  feed.update({ segmenter: null, mirror: true, effect: null, effects: runtime });
  assert.deepEqual((feed.layer()!.frame as unknown as FakeCanvas).content, ["video"]);
  feed.dispose();
});

test("brief tracking loss holds the costume, longer loss fades it out", async () => {
  const { runtime, log } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  const options = { segmenter: null, mirror: true, effect: STRAWBERRY, effects: runtime };
  await warmUp(feed, options);
  log.faceVisible = false; // e.g. a hand over the face
  await sleep(150);
  feed.update(options);
  assert.equal(count((feed.layer()!.frame as unknown as FakeCanvas).content, "strawberry"), 1, "held");
  await sleep(800);
  feed.update(options);
  assert.deepEqual((feed.layer()!.frame as unknown as FakeCanvas).content, ["video"], "faded out");
  feed.dispose();
});

test("REGRESSION: captured layers keep the effect and the canonical photo never applies it twice", async () => {
  // Two booths, both wearing the strawberry. Each renders its own person.
  const authority = fakeRuntime();
  const guest = fakeRuntime();
  const seg = fakeSegmenter();
  const own = new VideoFeed(() => video);
  const partner = new VideoFeed(() => video);
  await warmUp(own, { segmenter: seg.segmenter, mirror: true, effect: STRAWBERRY, effects: authority.runtime });
  await warmUp(partner, { segmenter: seg.segmenter, mirror: true, effect: STRAWBERRY, effects: guest.runtime });

  // What useBoothScene.captureLayer does: an independent, flattened copy.
  const capture = (feed: InstanceType<typeof VideoFeed>) => captureParticipant(feed.layer(), true)!;
  const ownLayer = capture(own);
  const partnerLayer = capture(partner); // sent to the authority as-is
  // Headroom: the photo layer is larger than the camera frame and records
  // where the camera image sits, so the costume above the head survives.
  assert.ok(ownLayer.content && ownLayer.content.y > 0, `content: ${JSON.stringify(ownLayer.content)}`);
  assert.equal(ownLayer.content!.width, 640);
  assert.equal(ownLayer.content!.height, 480);
  assert.ok(ownLayer.canvas.height > 480);
  assert.equal(count((ownLayer.canvas as unknown as FakeCanvas).content, "strawberry"), 1);

  const rendersBefore = authority.log.renders + guest.log.renders;
  const background = new FakeCanvas();
  background.content = ["backdrop"];
  const shot = composeShot(background as unknown as HTMLCanvasElement, [
    { slot: "left", layer: ownLayer, layout: { x: 0, y: 0, scale: 1, mirror: true } },
    { slot: "right", layer: partnerLayer, layout: { x: 0, y: 0, scale: 1, mirror: true } },
  ]);
  const content = (shot as unknown as FakeCanvas).content;

  // One strawberry per person, no more: composing never re-runs effects.
  assert.equal(count(content, "strawberry"), 2, `shot: ${content}`);
  assert.equal(authority.log.renders + guest.log.renders, rendersBefore);
  // Both people (with costumes) sit on the shared backdrop.
  assert.equal(content[0], "backdrop");
  // The captured copy is independent: later frames don't change the photo.
  own.update({ segmenter: seg.segmenter, mirror: true, effect: null, effects: authority.runtime });
  assert.equal(count((ownLayer.canvas as unknown as FakeCanvas).content, "strawberry"), 1);
  own.dispose();
  partner.dispose();
});

test("REGRESSION: a slow first render (shader/texture warm-up) doesn't permanently lower quality", async () => {
  const { effectsDiagnostics } = await import("../lib/effects/diagnostics.ts");
  const busy = (ms: number) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
  };
  const run = async (slowEvery: (n: number) => boolean) => {
    const { runtime } = fakeRuntime();
    const render = runtime.renderer.render.bind(runtime.renderer);
    let n = 0;
    runtime.renderer.render = (...args) => {
      if (slowEvery(++n)) busy(40);
      return render(...args);
    };
    const before = new Set(Object.keys(effectsDiagnostics.feeds));
    const feed = new VideoFeed(() => video);
    const options = { segmenter: null, mirror: true, effect: STRAWBERRY, effects: runtime };
    await warmUp(feed, options);
    for (let i = 0; i < 30; i++) feed.update(options);
    const id = Object.keys(effectsDiagnostics.feeds).find((k) => !before.has(k))!;
    const scale = effectsDiagnostics.feeds[Number(id)].renderScale;
    feed.dispose();
    return scale;
  };
  assert.equal(await run((n) => n === 1), 1, "one-off warm-up spike must not degrade");
  assert.ok((await run(() => true)) < 1, "a consistently slow device should render smaller");
});

test("GPU-bound devices (fast CPU timings, slow GPU) also get a lower render scale", async () => {
  const { effectsDiagnostics } = await import("../lib/effects/diagnostics.ts");
  const busy = (ms: number) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
  };
  const { runtime, log } = fakeRuntime();
  const render = runtime.renderer.render.bind(runtime.renderer);
  // WebGL calls return immediately; only a GPU sync reveals the real cost.
  runtime.renderer.render = (look, pose, motion, options) => {
    if (options.sync) busy(30);
    return render(look, pose, motion, options);
  };
  const before = new Set(Object.keys(effectsDiagnostics.feeds));
  const feed = new VideoFeed(() => video);
  const options = { segmenter: null, mirror: true, effect: STRAWBERRY, effects: runtime };
  await warmUp(feed, options);
  for (let i = 0; i < 40; i++) feed.update(options);
  const id = Object.keys(effectsDiagnostics.feeds).find((k) => !before.has(k))!;
  const stats = effectsDiagnostics.feeds[Number(id)];
  feed.dispose();
  assert.ok(log.syncs >= 2 && log.syncs < log.renders / 4, `GPU syncs are sampled: ${log.syncs}/${log.renders}`);
  assert.ok(stats.renderScale < 1, `scale ${stats.renderScale}, gpu ${stats.gpuCostMs}ms`);
});

// ------------------------------------------------------------ compositor

/** A context that records drawImage destinations (x, y, w, h). */
function recordingContext() {
  const draws: { src: unknown; rect: number[] }[] = [];
  const ctx = new Proxy({ draws } as Record<string, unknown>, {
    get: (t, p: string) =>
      p === "drawImage"
        ? (src: unknown, ...a: number[]) => draws.push({ src, rect: a.length === 8 ? a.slice(4) : a })
        : p in t
          ? t[p]
          : () => undefined,
    set: () => true,
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws };
}

const fakeCanvas = (w: number, h: number, label: string) => ({ width: w, height: h, label }) as unknown as HTMLCanvasElement;
const LAYOUT = { x: 0, y: 0, scale: 1, mirror: true };

test("placeholders are drawn underneath real people, whatever their slot", () => {
  const { ctx, draws } = recordingContext();
  const bg = fakeCanvas(1200, 800, "bg");
  const person = fakeCanvas(640, 480, "person");
  const ph = fakeCanvas(960, 720, "placeholder");
  composeScene(ctx, bg, [
    { slot: "left", layout: LAYOUT, layer: { frame: person, cutout: person } },
    { slot: "right", layout: LAYOUT, layer: { frame: ph, cutout: ph, placeholder: true } },
  ]);
  assert.deepEqual(
    draws.map((d) => (d.src as { label: string }).label),
    ["bg", "placeholder", "person"],
  );
});

test("placeholders never end up in photos; the slot stays empty", () => {
  const ph = fakeCanvas(960, 720, "placeholder");
  assert.equal(captureParticipant({ frame: ph, cutout: ph, placeholder: true }, true), null);
  assert.equal(captureParticipant({ frame: ph, cutout: ph, placeholder: true }, false), null);
  assert.equal(captureParticipant(null, true), null);
});

test("a captured layer with headroom lands exactly where the live person stood", () => {
  // Live: 640×480 cutout + overlay reaching 120 px above and 40 px left of the frame.
  const live = recordingContext();
  const cut = fakeCanvas(640, 480, "cutout");
  const overlay = { canvas: fakeCanvas(300, 400, "overlay"), alpha: 1, x: -40, y: -120, width: 300, height: 400 };
  composeScene(live.ctx, fakeCanvas(1200, 800, "bg"), [{ slot: "left", layout: LAYOUT, layer: { frame: cut, cutout: cut, overlay } }]);
  // Captured: one flattened canvas with the camera image at (40, 120).
  const shot = recordingContext();
  const flat = fakeCanvas(680, 600, "flat");
  const content = { x: 40, y: 120, width: 640, height: 480 };
  composeScene(shot.ctx, fakeCanvas(1200, 800, "bg"), [{ slot: "left", layout: LAYOUT, layer: { frame: flat, cutout: flat, content } }]);
  const [, liveCutout, liveOverlay] = live.draws;
  const [, flatDraw] = shot.draws;
  const k = 800 / 480;
  // The camera image itself is in the same place and size...
  assert.deepEqual(flatDraw.rect.map((n) => Math.round(n)), [
    Math.round(liveCutout.rect[0] - 40 * k),
    Math.round(liveCutout.rect[1] - 120 * k),
    Math.round(680 * k),
    Math.round(600 * k),
  ]);
  // ...and the live overlay was drawn above the frame's top edge, not clipped to it.
  assert.ok(liveOverlay.rect[1] < liveCutout.rect[1]);
});

test("content rects from the other device are validated", () => {
  const canvas = { width: 800, height: 600 };
  assert.deepEqual(sanitizeContent({ x: 40, y: 120, width: 640, height: 480 }, canvas), { x: 40, y: 120, width: 640, height: 480 });
  for (const bad of [null, "x", { x: -1, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 900, height: 10 }, { x: 0, y: 0, width: Number.NaN, height: 1 }, { x: 0, y: 0, width: 0, height: 0 }]) {
    assert.equal(sanitizeContent(bad, canvas), undefined, JSON.stringify(bad));
  }
});

// ------------------------------------------------------------ Phase 4B

const options = (effect: ReturnType<typeof normalizeEffect>, runtime: Runtime, segmenter: Segmenter | null = null) => ({ segmenter, mirror: true, effect, effects: runtime });

test("a combination (fruit + glasses + hearts) is one overlay: 3D drawn once, 2D on top", async () => {
  const { runtime, log } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  const combo = normalizeEffect({ items: ["strawberry", "sunglasses", "hearts"] });
  await warmUp(feed, options(combo, runtime));
  const overlay = (feed.layer()!.frame as unknown as FakeCanvas).content;
  assert.equal(count(overlay, "strawberry"), 1, `frame: ${overlay}`);
  assert.ok(overlay.includes("fill"), "2D accessories were drawn");
  // Hearts animate every frame, but the 3D character is reused while the pose holds.
  const renders = log.renders;
  for (let i = 0; i < 5; i++) feed.update(options(combo, runtime));
  assert.ok(log.renders - renders <= 5, "no extra 3D renders for animation");
  feed.dispose();
});

test("2D-only looks (animal ears) need no 3D render and reach above the head", async () => {
  const { runtime, log } = fakeRuntime();
  const seg = fakeSegmenter();
  const feed = new VideoFeed(() => video);
  await warmUp(feed, options(normalizeEffect({ items: ["bunny"] }), runtime, seg.segmenter));
  const layer = feed.layer()!;
  assert.equal(log.renders, 0);
  assert.ok(layer.overlay, "overlay present");
  assert.ok(layer.overlay!.y < 0.3 * 480 - 50, "ears extend above the forehead");
  feed.dispose();
});

test("colour + beauty grade the frame exactly once, after tracking and segmentation read it", async () => {
  const { runtime, log } = fakeRuntime();
  const seg = fakeSegmenter();
  const feed = new VideoFeed(() => video);
  const graded = setColor(STRAWBERRY, "film");
  await warmUp(feed, options(graded, runtime, seg.segmenter));
  const layer = feed.layer()!;
  const frame = (layer.frame as unknown as FakeCanvas).content;
  const cutout = (layer.cutout as unknown as FakeCanvas).content;
  // Graded once, right after the clean camera image (the costume part is graded separately).
  assert.deepEqual(frame.slice(0, 2), ["video", "graded"], `frame: ${frame}`);
  assert.equal(count(frame.slice(0, frame.indexOf("strawberry")), "graded"), 1, `frame: ${frame}`);
  assert.ok(cutout.includes("graded"), `the photo layer is graded too: ${cutout}`);
  assert.ok(seg.inputs.every((c) => c.join() === "video") && log.trackerInputs.every((c) => c.join() === "video"), "models see the clean camera");
  // The costume is graded with the camera so they match.
  assert.ok((layer.overlay!.canvas as unknown as FakeCanvas).content.includes("graded"));
  feed.dispose();
});

test("colour alone needs no face tracking and no overlay", async () => {
  const { runtime, log } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  const mono = setColor(normalizeEffect(null), "mono");
  await warmUp(feed, options(mono, runtime));
  const layer = feed.layer()!;
  assert.equal(log.trackers, 0);
  assert.equal(layer.overlay ?? null, null);
  assert.deepEqual((layer.frame as unknown as FakeCanvas).content, ["video", "graded"]);
  feed.dispose();
});

test("every effect renders without errors, alone and all together", async () => {
  const { runtime } = fakeRuntime();
  const feed = new VideoFeed(() => video);
  for (const e of EFFECTS) {
    const one = normalizeEffect({ items: [e.id] });
    await warmUp(feed, options(one, runtime));
    assert.ok(feed.layer()!.frame, e.id);
  }
  let all = normalizeEffect(null);
  for (const e of EFFECTS) all = toggleItem(all, e.id);
  for (let i = 0; i < 3; i++) feed.update(options(all, runtime));
  feed.dispose();
});

// ------------------------------------------------------------ Phase 4C

test("framing assistance zooms out so a tall effect fits, live and in the captured photo", async () => {
  const { runtime } = fakeRuntime();
  const seg = fakeSegmenter();
  const fitted = normalizeEffect({ items: ["strawberry"], fit: true });
  assert.equal(fitted.fit, true);
  const feed = new VideoFeed(() => video);
  await warmUp(feed, options(fitted, runtime, seg.segmenter));
  for (let i = 0; i < 60; i++) feed.update(options(fitted, runtime, seg.segmenter));
  const layer = feed.layer()!;
  const overlay = layer.overlay!;
  assert.ok(overlay.y < 0, "the strawberry reaches above the camera frame");
  assert.ok(layer.content && layer.content.y < 0, "extra headroom above the image");
  const head = -layer.content!.y;
  assert.ok(Math.abs(head - (0.02 * 480 - overlay.y)) < 2, `head ${head} vs overlay ${overlay.y}`);

  // Live: the costume's top now lands inside the photo.
  const live = recordingContext();
  composeScene(live.ctx, fakeCanvas(1200, 800, "bg"), [{ slot: "left", layout: LAYOUT, layer }]);
  const [, liveCut, liveOverlay] = live.draws;
  assert.ok(liveOverlay.rect[1] >= 0, `overlay top ${liveOverlay.rect[1]}`);
  // Photo: the flattened layer keeps the same zoom and position.
  const captured = captureParticipant(layer, true)!;
  assert.ok(captured.content!.y >= 0);
  const shot = recordingContext();
  composeScene(shot.ctx, fakeCanvas(1200, 800, "bg"), [
    { slot: "left", layout: LAYOUT, layer: { frame: captured.canvas, cutout: captured.canvas, content: captured.content } },
  ]);
  const [, flat] = shot.draws;
  const k = liveCut.rect[2] / 640;
  assert.ok(Math.abs(flat.rect[0] + captured.content!.x * k - liveCut.rect[0]) < 1, "same x");
  // The camera image sits below the flattened canvas's headroom.
  assert.ok(Math.abs(flat.rect[1] + (captured.canvas.height - 480) * k - liveCut.rect[1]) < 1, "same y");
  assert.ok(Math.abs(flat.rect[2] - (captured.canvas.width * k)) < 1, "same zoom");
  feed.dispose();

  // Off (the default): no zoom.
  const plain = new VideoFeed(() => video);
  await warmUp(plain, options(STRAWBERRY, runtime, seg.segmenter));
  assert.equal(plain.layer()!.content, undefined);
  plain.dispose();
});

test("unchanged camera frames are not segmented, tracked or graded again", async () => {
  const { runtime, log } = fakeRuntime();
  const seg = fakeSegmenter();
  let onFrame: (() => void) | null = null;
  const cam = {
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    label: "video",
    requestVideoFrameCallback(cb: () => void) {
      onFrame = cb;
      return 1;
    },
    cancelVideoFrameCallback() {},
  } as unknown as HTMLVideoElement;
  const feed = new VideoFeed(() => cam);
  const graded = normalizeEffect({ items: ["strawberry"], color: "film" });
  const opts = options(graded, runtime, seg.segmenter);
  feed.update(opts);
  onFrame!(); // frame callbacks work here
  await warmUp(feed, opts);
  onFrame!();
  feed.update(opts);
  const before = { seg: seg.inputs.length, track: log.trackerInputs.length, grades: log.grades };
  for (let i = 0; i < 5; i++) feed.update(opts); // display refreshes, no new camera frame
  assert.deepEqual({ seg: seg.inputs.length, track: log.trackerInputs.length, grades: log.grades }, before);
  assert.equal(count((feed.layer()!.frame as unknown as FakeCanvas).content, "strawberry"), 1);
  onFrame!();
  feed.update(opts);
  assert.equal(seg.inputs.length, before.seg + 1, "a new camera frame is processed");
  // A changed selection is applied at once, even without a new camera frame.
  feed.update(options(STRAWBERRY, runtime, seg.segmenter));
  assert.equal(seg.inputs.length, before.seg + 2);
  feed.dispose();
});

test("a feed whose GPU can't keep up switches to 2D hoods instead of stuttering", async () => {
  const { runtime } = fakeRuntime();
  const slow = runtime.renderer.render.bind(runtime.renderer);
  let threeD = 0;
  runtime.renderer.render = (...args) => {
    threeD += 1;
    const until = performance.now() + 19;
    while (performance.now() < until) {
      // busy: a GPU-bound 3D render
    }
    return slow(...args);
  };
  const seg = fakeSegmenter();
  const feed = new VideoFeed(() => video);
  await warmUp(feed, options(STRAWBERRY, runtime, seg.segmenter));
  for (let i = 0; i < 140; i++) feed.update(options(STRAWBERRY, runtime, seg.segmenter));
  const after = threeD;
  for (let i = 0; i < 5; i++) feed.update(options(STRAWBERRY, runtime, seg.segmenter));
  assert.equal(threeD, after, "no more 3D renders once on the 2D fallback");
  assert.ok(feed.layer()!.overlay, "the hood is still drawn (in 2D)");
  feed.dispose();
});

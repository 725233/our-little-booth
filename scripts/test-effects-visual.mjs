// Visual + functional test of live AR effects with a simulated webcam.
//
//   1. Put a face video at test-results/phase4a/media/webcam.mjpeg (MJPEG, 640×480).
//   2. Run `npm run dev` (http://localhost:3000).
//   3. node scripts/test-effects-visual.mjs [baseUrl] [--contact]
//
// --contact: instead of the full run, try every effect (plus colour looks,
// beauty and a few combinations) through the real picker and save one
// contact sheet (contact-sheet.png) for visual review.
//
// Chrome uses the video as its camera (--use-file-for-fake-video-capture) and
// is driven over the DevTools protocol. Screenshots, diagnostics, FPS and the
// downloaded photostrip go to test-results/phase4a/. Development only: it
// reads the dev-only window.__olbEffects counters.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CONTACT = process.argv.includes("--contact");
// --mobile: emulated Android phone (390×844, touch, Android Chrome UA) with
// 4× CPU throttling: responsive layout, tap targets, adaptive quality.
// Emulation only: no real device, GPU or thermal behaviour.
const MOBILE = process.argv.includes("--mobile");
const BASE = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:3000";
// OLB_TEST_OUT picks another output folder (e.g. to compare runs); the clip stays in phase4a/media.
const OUT = resolve(process.env.OLB_TEST_OUT ?? "test-results/phase4a");
const FRAMES = join(OUT, "frames");
const VIDEO = resolve("test-results/phase4a/media/webcam.mjpeg");
const CLIP_SECONDS = 54;
const PORT = 9333;
const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => existsSync(p));

if (!existsSync(VIDEO)) throw new Error(`Missing ${VIDEO}`);
if (!CHROME) throw new Error("Chrome not found");
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });
mkdirSync(join(OUT, "download"), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = join(tmpdir(), `olb-effects-${Date.now()}`);
const chrome = spawn(
  CHROME,
  [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--headless=new",
    "--no-first-run",
    "--window-size=1400,1200",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${VIDEO}`,
    "--autoplay-policy=no-user-gesture-required",
    "--ignore-gpu-blocklist",
    "--enable-gpu",
    "--enable-unsafe-swiftshader",
    "about:blank",
  ],
  { stdio: "ignore" },
);

// ------------------------------------------------------------ CDP client
let ws;
let nextId = 1;
const pending = new Map();
const consoleLines = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r, j) => {
          ws.onopen = r;
          ws.onerror = j;
        });
        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data);
          if (msg.id && pending.has(msg.id)) {
            const { resolve: ok, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message));
            else ok(msg.result);
          } else if (msg.method === "Runtime.consoleAPICalled") {
            const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
            consoleLines.push(`[${msg.params.type}] ${text}`);
          } else if (msg.method === "Runtime.exceptionThrown") {
            consoleLines.push(`[exception] ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
          }
        };
        return;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error("Could not connect to Chrome");
}
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((ok, reject) => pending.set(id, { resolve: ok, reject }));
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, timeoutMs = 30_000, label = expression) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await evaluate(expression).catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}
const clickByText = (text) =>
  evaluate(`(() => { const el = [...document.querySelectorAll('button')].find(b => b.textContent.trim().includes(${JSON.stringify(text)}) && !b.disabled); el?.click(); return !!el; })()`);
const clickByLabel = (label) =>
  evaluate(`(() => { const el = document.querySelector('[aria-label=${JSON.stringify(label)}], [title=${JSON.stringify(label)}]'); el?.click(); return !!el; })()`);

async function stageClip() {
  return evaluate(`(() => { const r = document.querySelector('canvas[role=img]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`);
}
async function shot(file, clip) {
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  writeFileSync(file, Buffer.from(r.data, "base64"));
}
/** The stage canvas at its native 1200×800 (exactly what photos are made from). */
async function stagePng(file) {
  const data = await evaluate(`document.querySelector('canvas[role=img]').toDataURL('image/png')`);
  writeFileSync(file, Buffer.from(data.split(",")[1], "base64"));
}

const perfHook = `(() => {
  const raf = window.requestAnimationFrame.bind(window);
  const s = (window.__olbPerf = { frames: 0, busy: 0, samples: [] });
  window.requestAnimationFrame = (cb) => raf((t) => {
    const a = performance.now();
    cb(t);
    const d = performance.now() - a;
    s.frames += 1; s.busy += d; s.samples.push(d);
    if (s.samples.length > 4000) s.samples.shift();
  });
})();`;

async function measureFps(label, ms = 6000) {
  await evaluate(`(window.__olbPerf.frames = 0, window.__olbPerf.busy = 0, window.__olbPerf.samples = [], true)`);
  const t0 = Date.now();
  await sleep(ms);
  const p = await evaluate(`(() => { const s = window.__olbPerf; const sorted = [...s.samples].sort((a,b)=>a-b); return { frames: s.frames, busy: s.busy, p95: sorted[Math.floor(sorted.length*0.95)] ?? 0, max: sorted[sorted.length-1] ?? 0 }; })()`);
  const seconds = (Date.now() - t0) / 1000;
  const result = { label, fps: +(p.frames / seconds).toFixed(1), avgFrameWorkMs: +(p.busy / Math.max(1, p.frames)).toFixed(2), p95FrameWorkMs: +p.p95.toFixed(2), maxFrameWorkMs: +p.max.toFixed(1) };
  console.log("  perf", JSON.stringify(result));
  return result;
}
const diagnostics = () => evaluate(`JSON.parse(JSON.stringify(window.__olbEffects ?? null))`);

// ------------------------------------------------------------ contact sheet
const inPanel = (js) => evaluate(`(() => { const panel = document.querySelector('section[aria-label=Effects]'); if (!panel) return false; ${js} })()`);
const tab = (label) => inPanel(`const b = [...panel.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b;`);
const tile = (title) => inPanel(`const b = panel.querySelector('button[title=' + JSON.stringify(${JSON.stringify(title)}) + ']'); b?.click(); return !!b;`);
const slider = (name, value) =>
  inPanel(`const l = [...panel.querySelectorAll('label')].find(l => l.textContent.includes(${JSON.stringify(name)})); const i = l?.querySelector('input'); if (!i) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(value))}); i.dispatchEvent(new Event('input', { bubbles: true })); return true;`);

const CATEGORY_OF = {
  Strawberry: "Fruits", Blueberry: "Fruits", Peach: "Fruits", Avocado: "Fruits", Banana: "Fruits",
  Bunny: "Animals", Kitty: "Animals", Puppy: "Animals", Bear: "Animals",
  Hearts: "Romantic", "Heart crown": "Romantic", Blush: "Romantic", Sparkles: "Romantic", Ribbons: "Romantic",
  Sunglasses: "Accessories", "Round glasses": "Accessories", Moustache: "Accessories", Crown: "Accessories",
};
async function pick(...titles) {
  for (const t of titles) {
    if (!(await tab(CATEGORY_OF[t]))) throw new Error(`no tab for ${t}`);
    if (!(await tile(t))) throw new Error(`no tile ${t}`);
  }
}
async function colour(name) {
  await tab("Colour");
  if (!(await tile(name))) throw new Error(`no colour ${name}`);
}
async function beauty(name, percent) {
  await tab("Beauty");
  if (!(await slider(name, percent))) throw new Error(`no slider ${name}`);
}

async function fit(on) {
  if (!(await tab("Animals"))) throw new Error("no tab");
  return inPanel(`const l = [...panel.querySelectorAll('label')].find(l => l.textContent.includes('Fit effects in frame')); const i = l?.querySelector('input'); if (!i) return false; if (i.checked !== ${on}) i.click(); return true;`);
}

/** JS heap after a forced GC, and Three.js resource counts, for the leak check. */
async function memory() {
  await send("HeapProfiler.collectGarbage");
  const heap = await send("Runtime.getHeapUsage");
  const gpu = await evaluate("window.__olbEffects?.gpu ?? null");
  return { heapMB: Math.round((heap.usedSize / 1048576) * 10) / 10, gpu };
}

async function contactSheet() {
  const entries = [
    ...Object.keys(CATEGORY_OF).map((t) => [t, () => pick(t)]),
    ...["Film", "Peach", "Dreamy", "Vintage", "Black & white"].map((c) => [`Colour: ${c}`, () => colour(c)]),
    ["Beauty: smooth skin 100%", () => beauty("Smooth skin", 100)],
    ["Beauty: soft glow 100%", () => beauty("Soft glow", 100)],
    ["Beauty: warm light 100%", () => beauty("Warm light", 100)],
    ["Bunny + Sunglasses + Hearts", () => pick("Bunny", "Sunglasses", "Hearts")],
    ["Peach + Round glasses + Blush", () => pick("Peach", "Round glasses", "Blush")],
    ["Kitty + Moustache + Sparkles", () => pick("Kitty", "Moustache", "Sparkles")],
    ["Avocado + Film 60%", async () => { await pick("Avocado"); await colour("Film"); await slider("Strength", 60); }],
    ["Ribbons + Blush + Sparkles + Warm 60%", async () => { await pick("Ribbons", "Blush", "Sparkles"); await beauty("Warm light", 60); }],
    ["Heart crown + Glow 60% + Smooth 60%", async () => { await pick("Heart crown"); await beauty("Soft glow", 60); await beauty("Smooth skin", 60); }],
    ["Bunny + Fit effects in frame", async () => { await pick("Bunny"); if (!(await fit(true))) throw new Error("no fit toggle"); }],
    ["Crown + Fit effects in frame", async () => { await pick("Crown"); await fit(true); }],
    ["Banana + Fit effects in frame", async () => { await pick("Banana"); await fit(true); }],
  ];
  await evaluate(`(window.__sheet = [], true)`);
  report.contact = [];
  report.memory = { start: await memory() };
  for (const [label, apply] of entries) {
    await clickByText("Remove all effects");
    await sleep(300);
    await apply();
    await sleep(1800); // fade-in + a few animation frames
    const d = await diagnostics();
    const feed = d && Object.values(d.feeds).at(-1);
    report.contact.push({ label, renders: feed?.renders ?? 0, renderCostMs: feed?.renderCostMs, gradeCostMs: feed?.gradeCostMs, scale: feed?.renderScale });
    await evaluate(`(() => { const src = document.querySelector('canvas[role=img]'); const c = document.createElement('canvas'); c.width = 400; c.height = 267; c.getContext('2d').drawImage(src, 0, 0, 400, 267); window.__sheet.push({ label: ${JSON.stringify(label)}, c }); return true; })()`);
    console.log("  captured", label);
    if (label.includes("Fit")) await fit(false);
  }
  report.perf.push(await measureFps("combo (heart crown + glow + smooth) on backdrop"));

  // Effect switching: cycle every fruit (and a 2D look) three times; memory must settle.
  report.memory.afterSheet = await memory();
  for (let round = 0; round < 3; round++) {
    for (const t of ["Strawberry", "Blueberry", "Peach", "Avocado", "Banana", "Bunny"]) {
      await clickByText("Remove all effects");
      await pick(t);
      await sleep(500);
    }
  }
  await clickByText("Remove all effects");
  await sleep(500);
  report.memory.afterSwitching = await memory();
  await sleep(16000); // > engine release grace period
  report.memory.afterRelease = await memory();
  console.log("  memory", JSON.stringify(report.memory));
  const data = await evaluate(`(() => {
    const cols = 6, w = 400, h = 267, lh = 30, gap = 8;
    const rows = Math.ceil(window.__sheet.length / cols);
    const out = document.createElement('canvas');
    out.width = cols * (w + gap) + gap; out.height = rows * (h + lh + gap) + gap + 40;
    const x = out.getContext('2d');
    x.fillStyle = '#fbf6f1'; x.fillRect(0, 0, out.width, out.height);
    x.fillStyle = '#3a2228'; x.font = '600 20px sans-serif';
    x.fillText('Our Little Booth · Phase 4C effects (simulated webcam, headless Chrome)', gap, 28);
    window.__sheet.forEach(({ label, c }, i) => {
      const cx = gap + (i % cols) * (w + gap), cy = 40 + gap + Math.floor(i / cols) * (h + lh + gap);
      x.drawImage(c, cx, cy);
      x.fillStyle = '#3a2228'; x.font = '500 15px sans-serif';
      x.fillText(label, cx + 4, cy + h + 21);
    });
    return out.toDataURL('image/png');
  })()`);
  writeFileSync(join(OUT, "contact-sheet.png"), Buffer.from(data.split(",")[1], "base64"));
  console.log("  contact sheet saved");
}

// ------------------------------------------------------------ mobile
/** Layout problems: horizontal overflow, and tappable controls under 40 px. */
const layoutAudit = () =>
  evaluate(`(() => {
    const vw = innerWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    const offscreen = [...document.querySelectorAll('button, input, a, [role=tab]')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0) return false;
      // Inside a horizontal scroller is fine; off the page is not.
      let p = el.parentElement, scroller = false;
      while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') { scroller = true; break; } p = p.parentElement; }
      return !scroller && (r.right > vw + 1 || r.left < -1);
    }).map((el) => el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30));
    const small = [...document.querySelectorAll('button, [role=tab], input[type=range], input[type=checkbox]')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0) return false;
      const hit = el.closest('label') ? el.closest('label').getBoundingClientRect() : r;
      return Math.min(hit.width, hit.height) < 32;
    }).map((el) => (el.getAttribute('aria-label') || el.title || el.textContent.trim()).slice(0, 30) + ' ' + Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height));
    return { viewport: vw + 'x' + innerHeight, overflow, offscreen, small, coarse: matchMedia('(pointer: coarse)').matches };
  })()`);

async function mobileRun() {
  report.mobile = { booth: await layoutAudit() };
  await shot(join(OUT, "m1-booth.png"));
  await clickByLabel("Show effects");
  await waitFor(`!!document.querySelector('section[aria-label=Effects]')`, 5000, "effects panel");
  await pick("Strawberry");
  // Production builds have no diagnostics (layout audit only there).
  if (await evaluate("!!window.__olbEffects")) await waitFor(`Object.values(window.__olbEffects?.feeds ?? {}).some(f => f.renders > 0)`, 60_000, "first render");
  else await sleep(8000);
  report.mobile.panel = await layoutAudit();
  await evaluate(`document.querySelector('section[aria-label=Effects]').scrollIntoView({ block: 'end' })`);
  await shot(join(OUT, "m2-effects-panel.png"));
  for (const t of ["Beauty", "Colour"]) {
    await tab(t);
    await sleep(300);
    report.mobile[`tab ${t}`] = await layoutAudit();
  }
  await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  report.perf.push(await measureFps("mobile emulation, 4× CPU throttle: backdrop + strawberry", 15000));
  const d = await diagnostics();
  const feed = d && Object.values(d.feeds).at(-1);
  report.mobile.adaptive = { scene: d?.scene, renderScale: feed?.renderScale, lite: feed?.lite, trackCostMs: feed?.trackCostMs, renderCostMs: feed?.renderCostMs };
  await clickByText("Remove all effects");
  await pick("Bunny");
  await fit(true);
  await sleep(2500);
  await evaluate(`window.scrollTo(0, 0)`);
  await shot(join(OUT, "m3-bunny-fit.png"));
  await send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.log("  mobile", JSON.stringify(report.mobile));
}

// ------------------------------------------------------------ run
const report = { base: BASE, startedAt: new Date().toISOString(), perf: [], timeline: [], notes: [] };
try {
  await connect();
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: perfHook });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: join(OUT, "download") }).catch(() =>
    send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: join(OUT, "download") }),
  );
  if (MOBILE) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setUserAgentOverride", {
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      platform: "Android",
    });
  } else {
    await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1200, deviceScaleFactor: 1, mobile: false });
  }

  report.gpu = await evaluate(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const ext = gl?.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? 'webgl2 (renderer hidden)' : 'no webgl2'); })()`);
  console.log("GPU:", report.gpu);

  console.log("Open booth");
  await send("Page.navigate", { url: `${BASE}/booth` });
  await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Turn on camera'))`, 60_000, "camera prompt");
  // The button is server-rendered; keep clicking until React has hydrated it.
  let cameraStart = 0;
  for (let i = 0; i < 40; i++) {
    await clickByText("Turn on camera");
    cameraStart = Date.now();
    await sleep(750);
    if (await evaluate(`!document.body.innerText.includes('Turn on camera')`)) break;
  }
  await waitFor(`!document.body.innerText.includes('Turn on camera')`, 30_000, "camera ready");
  await sleep(4000); // background removal model warms up
  if (MOBILE) {
    await mobileRun();
    throw Object.assign(new Error("mobile-done"), { done: true });
  }
  if (CONTACT) {
    await clickByLabel("Show effects");
    await waitFor(`!!document.querySelector('section[aria-label=Effects]')`, 5000, "effects panel");
    await pick("Strawberry");
    const chosenAt = Date.now();
    await waitFor(`Object.values(window.__olbEffects?.feeds ?? {}).some(f => f.renders > 0)`, 60_000, "first render");
    report.firstEffectMs = Date.now() - chosenAt;
    console.log(`  engines ready after ${report.firstEffectMs} ms`);
    await contactSheet();
    throw Object.assign(new Error("contact-done"), { done: true });
  }
  await shot(join(OUT, "01-booth-no-effect.png"), await stageClip());
  report.perf.push(await measureFps("backdrop (segmentation) — no effect"));

  console.log("Open effects panel + choose Strawberry");
  await clickByLabel("Show effects");
  await waitFor(`!!document.querySelector('section[aria-label=Effects]')`, 5000, "effects panel");
  await clickByText("Strawberry");
  const chosenAt = Date.now();
  await waitFor(`Object.values(window.__olbEffects?.feeds ?? {}).some(f => f.renders > 0)`, 60_000, "first strawberry render");
  report.firstEffectMs = Date.now() - chosenAt;
  console.log(`  first strawberry after ${report.firstEffectMs} ms; delegate ${(await diagnostics())?.delegate}`);
  await sleep(1500);
  await shot(join(OUT, "02-effects-panel.png"));

  // Sample the whole clip loop: stage image + pose diagnostics.
  console.log("Sample a full loop of the clip");
  const loopStart = Date.now();
  for (let i = 0; Date.now() - loopStart < (CLIP_SECONDS + 2) * 1000; i++) {
    const tClip = (((Date.now() - cameraStart) / 1000) % CLIP_SECONDS).toFixed(1);
    const file = join(FRAMES, `t${String(i).padStart(3, "0")}.png`);
    await stagePng(file);
    const d = await diagnostics();
    const feed = Object.values(d.feeds)[0];
    report.timeline.push({ i, tClip: +tClip, file, pose: feed?.pose ?? null, detections: feed?.detections, misses: feed?.misses });
    await sleep(900);
  }
  const d1 = await diagnostics();
  report.trackingAfterLoop = d1;
  report.perf.push(await measureFps("backdrop (segmentation) + strawberry"));

  console.log("Original camera background + strawberry");
  await clickByText("Original");
  await sleep(2000);
  await stagePng(join(OUT, "05-original-background-strawberry.png"));
  report.perf.push(await measureFps("original camera + strawberry"));
  await clickByText("Remove all effects");
  await sleep(500);
  report.perf.push(await measureFps("original camera — no effect"));
  await stagePng(join(OUT, "06-original-background-no-effect.png"));

  console.log("Four-photo session with the strawberry on a backdrop");
  await clickByText("Strawberry");
  await evaluate(`(() => { const t = [...document.querySelectorAll('button')].find(b => b.title && !['Original','Upload','Strawberry','None'].includes(b.title) && b.closest('[aria-label=Background]')); t?.click(); return t?.title; })()`).then((t) => report.notes.push(`backdrop for session: ${t}`));
  await sleep(2500);
  await clickByLabel("Start the photo session");
  const sessionStart = Date.now();
  let trayShots = 0;
  while (Date.now() - sessionStart < 60_000) {
    if (await evaluate(`document.body.innerText.includes('Download PNG')`)) break;
    const n = await evaluate(`document.querySelectorAll('[data-shot-filled], main img, main canvas').length`).catch(() => 0);
    trayShots = Math.max(trayShots, n);
    await sleep(1000);
  }
  await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Download PNG') && !b.disabled)`, 30_000, "studio");
  await sleep(4000); // printing animation
  await shot(join(OUT, "07-strip-studio.png"));
  const before = new Set(readdirSync(join(OUT, "download")));
  await clickByText("Download PNG");
  let downloaded = null;
  for (let i = 0; i < 40 && !downloaded; i++) {
    await sleep(500);
    downloaded = readdirSync(join(OUT, "download")).find((f) => !before.has(f) && f.endsWith(".png")) ?? null;
  }
  report.download = downloaded;
  console.log("  downloaded:", downloaded);
} catch (error) {
  // Contact-sheet mode ends by throwing { done: true }.
  if (!error?.done) {
    report.error = String(error?.stack ?? error);
    console.error(error);
    await shot(join(OUT, "error.png")).catch(() => {});
  }
} finally {
  report.console = consoleLines.filter((l) => !/Download the React DevTools|\[HMR\]|Fast Refresh/.test(l)).slice(-80);
  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
  ws?.close();
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}

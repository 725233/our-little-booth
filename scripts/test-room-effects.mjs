// Phase 4C: two-person room end-to-end test in ONE headless Chrome with two
// isolated browser contexts (separate cookies/storage = two anonymous users),
// both on the simulated webcam. Checks effect sync, independent selections,
// combined effects, reconnect (offline blip + reload) and that both people
// download byte-identical photostrips.
//
// Simulated only: same machine, same fake camera clip, loopback WebRTC.
// Needs `npm run dev` and a configured Supabase project. Creates ONE room
// (Supabase allows 10 per user per hour). Nothing is printed from .env.local.
//   node scripts/test-room-effects.mjs [baseUrl]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BASE = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:3000";
const OUT = resolve(process.env.OLB_TEST_OUT ?? "test-results/phase4c/room");
const VIDEO = resolve("test-results/phase4a/media/webcam.mjpeg");
const PORT = 9334;
const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => existsSync(p));
if (!existsSync(VIDEO)) throw new Error(`Missing ${VIDEO}`);
if (!CHROME) throw new Error("Chrome not found");
rmSync(OUT, { recursive: true, force: true });
for (const d of ["a", "b"]) mkdirSync(join(OUT, `download-${d}`), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(
  CHROME,
  [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${join(tmpdir(), `olb-room-${Date.now()}`)}`,
    "--headless=new",
    "--no-first-run",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${VIDEO}`,
    "--autoplay-policy=no-user-gesture-required",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--ignore-gpu-blocklist",
    "--enable-gpu",
    "about:blank",
  ],
  { stdio: "ignore" },
);

// ------------------------------------------------------------ tiny CDP client
async function socket(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, fail) => {
    ws.onopen = ok;
    ws.onerror = fail;
  });
  let id = 1;
  const pending = new Map();
  const events = [];
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { ok, fail } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) fail(new Error(msg.error.message));
      else ok(msg.result);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      const n = id++;
      pending.set(n, { ok, fail });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  return { send, events, close: () => ws.close() };
}

async function browser() {
  for (let i = 0; i < 50; i++) {
    try {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      return socket(webSocketDebuggerUrl);
    } catch {
      await sleep(200);
    }
  }
  throw new Error("Could not connect to Chrome");
}

/** A page in its own isolated browser context. */
async function person(root, name) {
  const { browserContextId } = await root.send("Target.createBrowserContext", { disposeOnDetach: true });
  const { targetId } = await root.send("Target.createTarget", { url: "about:blank", browserContextId });
  await root.send("Browser.setDownloadBehavior", { behavior: "allow", browserContextId, downloadPath: join(OUT, `download-${name}`) });
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = await socket(list.find((t) => t.id === targetId).webSocketDebuggerUrl);
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  await page.send("Network.enable");
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1300, height: 1100, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => {
    const r = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, timeoutMs, label) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(300);
    }
    throw new Error(`${name}: timed out waiting for ${label}`);
  };
  const click = (text) =>
    evaluate(`(() => { const el = [...document.querySelectorAll('button')].find(b => b.textContent.trim().includes(${JSON.stringify(text)}) && !b.disabled); el?.click(); return !!el; })()`);
  const clickLabel = (label) =>
    evaluate(`(() => { const el = document.querySelector(${JSON.stringify(`[aria-label=${JSON.stringify(label)}]`)}); if (!el || el.disabled) return false; el.click(); return true; })()`);
  /** Click until the button is gone (server-rendered buttons ignore clicks until hydrated). */
  const press = async (text, timeoutMs = 30_000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      await click(text);
      await sleep(700);
      if (!(await evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.includes(${JSON.stringify(text)}))`))) return;
    }
    throw new Error(`${name}: "${text}" never went away`);
  };
  const inPanel = (js) => evaluate(`(() => { const panel = document.querySelector('section[aria-label=Effects]'); if (!panel) return false; ${js} })()`);
  const pick = async (category, title) => {
    await inPanel(`const b = [...panel.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === ${JSON.stringify(category)}); b?.click(); return !!b;`);
    await sleep(150);
    if (!(await inPanel(`const b = panel.querySelector('button[title=' + JSON.stringify(${JSON.stringify(title)}) + ']'); b?.click(); return !!b;`))) throw new Error(`${name}: no tile ${title}`);
  };
  const panelText = () => inPanel(`return panel.innerText;`);
  const stage = async (file) => {
    const data = await evaluate(`document.querySelector('canvas[role=img]').toDataURL('image/png')`);
    writeFileSync(file, Buffer.from(data.split(",")[1], "base64"));
  };
  const diag = () => evaluate(`JSON.parse(JSON.stringify(window.__olbEffects ?? null))`);
  const consoleErrors = () =>
    page.events
      .filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Runtime.consoleAPICalled" && e.params.type === "error"))
      .map((e) => (e.params.exceptionDetails?.exception?.description ?? e.params.args?.map((a) => a.value ?? a.description).join(" ") ?? "").slice(0, 200));
  return { name, page, evaluate, waitFor, click, clickLabel, press, pick, panelText, stage, diag, consoleErrors };
}

// ------------------------------------------------------------ checks
const report = { base: BASE, startedAt: new Date().toISOString(), checks: [], notes: [] };
let failures = 0;
const check = (label, ok, detail = "") => {
  report.checks.push({ label, ok, detail });
  console.log(`${ok ? "✔" : "✖"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};
const bothVideos = `(() => { const v = [...document.querySelectorAll('video')]; return v.length >= 2 && v.every(x => x.readyState >= 2 && x.videoWidth > 0); })()`;
const feedsTracking = (d) => Object.values(d?.feeds ?? {}).filter((f) => f.detections > 0).length;

async function startCamera(p) {
  await p.waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Turn on camera'))`, 60_000, "camera prompt");
  await p.press("Turn on camera");
}

try {
  const root = await browser();
  const a = await person(root, "a");
  const b = await person(root, "b");

  console.log("Create the room (A) and join it (B)");
  await a.page.send("Page.navigate", { url: `${BASE}/room` });
  await a.waitFor(`[...document.querySelectorAll('button')].some(x => x.textContent.includes('Create our booth'))`, 60_000, "create button");
  await a.press("Create our booth");
  await a.waitFor(`!!document.querySelector('input[aria-label="Invitation link"]')?.value`, 30_000, "invite link");
  const link = await a.evaluate(`document.querySelector('input[aria-label="Invitation link"]').value`);
  check("creator gets an invitation link", /#r=.+&t=.+/.test(link));
  await b.page.send("Page.navigate", { url: link });
  await b.waitFor(`[...document.querySelectorAll('button')].some(x => x.textContent.includes('Join the booth'))`, 60_000, "join button");
  await b.press("Join the booth");
  await Promise.all([startCamera(a), startCamera(b)]);
  await Promise.all([a.waitFor(bothVideos, 60_000, "partner video"), b.waitFor(bothVideos, 60_000, "partner video")]);
  check("both see each other's video (WebRTC)", true);
  await sleep(3000);

  console.log("Independent, combined selections");
  for (const p of [a, b]) {
    await p.clickLabel("Show effects");
    await p.waitFor(`!!document.querySelector('section[aria-label=Effects]')`, 8000, "effects panel");
  }
  await a.pick("Fruits", "Strawberry");
  await a.pick("Accessories", "Sunglasses");
  await b.pick("Animals", "Bunny");
  await b.pick("Romantic", "Hearts");
  await b.pick("Colour", "Film");
  await Promise.all([a, b].map((p) => p.waitFor(`Object.values(window.__olbEffects?.feeds ?? {}).filter(f => f.detections > 0).length >= 2`, 60_000, "both faces tracked")));
  await sleep(2500);
  const [ta, tb] = [await a.panelText(), await b.panelText()];
  check("A sees B's selection", /Your person:\s*Bunny/i.test(ta) && /Hearts/.test(ta) && /Film/i.test(ta), ta.split("\n").find((l) => l.startsWith("Your person:")));
  check("B sees A's selection", /Your person:\s*Strawberry/i.test(tb) && /Sunglasses/.test(tb), tb.split("\n").find((l) => l.startsWith("Your person:")));
  check("selections stay independent (A wears no bunny, B no strawberry)", !/Bunny/.test(ta.split("Your person")[0]) && !/Strawberry/.test(tb.split("Your person")[0]));
  const [da, db] = [await a.diag(), await b.diag()];
  check("each device renders BOTH people's effects (receiver side)", feedsTracking(da) >= 2 && feedsTracking(db) >= 2, `A tracks ${feedsTracking(da)}, B tracks ${feedsTracking(db)}`);
  await a.stage(join(OUT, "a-stage-effects.png"));
  await b.stage(join(OUT, "b-stage-effects.png"));

  console.log("Change on one side only");
  await a.pick("Fruits", "Strawberry"); // off
  await a.pick("Fruits", "Peach");
  await b.waitFor(`document.querySelector('section[aria-label=Effects]')?.innerText.match(/Your person:\\s*Peach/)`, 10_000, "peach synced");
  check("a change syncs within seconds and B's own look is untouched", /Bunny/.test((await b.panelText()).split("Your person")[0]));

  console.log("Reconnect: B goes offline for 8 s");
  await b.page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await sleep(8000);
  await b.page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const t0 = Date.now();
  await Promise.all([a.waitFor(bothVideos, 60_000, "video after blip"), b.waitFor(bothVideos, 60_000, "video after blip")]);
  await sleep(4000);
  const afterBlipA = await a.panelText();
  const afterBlipB = await b.panelText();
  check("after a network blip both keep their own and the partner's effects", /Your person:\s*Bunny/.test(afterBlipA) && /Your person:\s*Peach/.test(afterBlipB), `recovered in ≤${Math.round((Date.now() - t0) / 1000)} s`);
  report.notes.push("Note: loopback WebRTC may survive an 8 s offline emulation without ICE restart; this mainly exercises signalling/state resync.");

  console.log("Reconnect: B reloads the page");
  await b.page.send("Page.reload");
  await sleep(2500);
  if (await b.evaluate(`[...document.querySelectorAll('button')].some(x => x.textContent.includes('Join the booth'))`)) await b.press("Join the booth");
  await startCamera(b);
  await Promise.all([a.waitFor(bothVideos, 90_000, "video after reload"), b.waitFor(bothVideos, 90_000, "video after reload")]);
  await sleep(3000);
  await b.clickLabel("Show effects");
  await b.waitFor(`!!document.querySelector('section[aria-label=Effects]')`, 8000, "effects panel");
  await sleep(1500);
  const reloadB = await b.panelText();
  const reloadA = await a.panelText();
  check("after B reloads, B still sees A's effect", /Your person:\s*Peach/.test(reloadB), reloadB.split("\n").find((l) => l.startsWith("Your person:")));
  const bKept = /Bunny/.test(reloadB.split("Your person")[0]);
  report.notes.push(`After reload, B's own selection ${bKept ? "was restored from the shared room state" : "was reset"}; A sees: ${reloadA.split("\n").find((l) => l.startsWith("Your person:"))}`);
  check("after B reloads, both sides agree on B's effect", bKept === /Your person:\s*Bunny/.test(reloadA));
  if (!bKept) {
    await b.pick("Animals", "Bunny");
    await b.pick("Romantic", "Hearts");
  }
  await sleep(2000);

  console.log("Photo session: both ready, both download");
  await a.clickLabel("I'm ready");
  await b.clickLabel("I'm ready");
  await Promise.all(
    [a, b].map((p) => p.waitFor(`[...document.querySelectorAll('button')].some(x => x.textContent.includes('Download PNG') && !x.disabled)`, 120_000, "strip studio")),
  );
  await sleep(1500);
  for (const p of [a, b]) await p.click("Download PNG");
  const files = {};
  const end = Date.now() + 30_000;
  while (Date.now() < end && Object.keys(files).length < 2) {
    for (const n of ["a", "b"]) {
      const f = readdirSync(join(OUT, `download-${n}`)).find((x) => x.endsWith(".png"));
      if (f) files[n] = join(OUT, `download-${n}`, f);
    }
    await sleep(500);
  }
  check("both people downloaded a strip", Object.keys(files).length === 2, JSON.stringify(Object.keys(files)));
  if (files.a && files.b) {
    await sleep(1000); // let the writes finish
    const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 16);
    const [ha, hb] = [hash(files.a), hash(files.b)];
    check("the two strips are byte-identical", ha === hb, `${ha} / ${hb}`);
  }

  const errors = { a: a.consoleErrors(), b: b.consoleErrors() };
  // Expected while offline (fetch/realtime failures during the emulated blip).
  const unexpected = [...errors.a, ...errors.b].filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|network|WebSocket|realtime|offline/i.test(e));
  report.consoleErrors = errors;
  check("no unexpected console errors", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));

  console.log("Leave");
  for (const p of [b, a]) {
    // "Leave booth" asks window.confirm, which would block CDP evaluation.
    await p.evaluate("(window.confirm = () => true, true)");
    await p.clickLabel("Leave booth");
  }
  await sleep(2000);
} catch (error) {
  failures += 1;
  report.error = error instanceof Error ? error.message : String(error);
  console.error("✖", report.error);
} finally {
  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
  chrome.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll room effect checks passed");
process.exit(failures ? 1 : 0);

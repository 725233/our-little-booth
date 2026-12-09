// Phase 4C: scene quality governor, framing option and 2D fallbacks. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { QualityGovernor } from "../lib/scene/quality.ts";
import { NO_EFFECT, normalizeEffect, sameEffect, setFit } from "../lib/effects/catalog.ts";

function run(g: QualityGovernor, from: number, ms: number, workMs: number, interval = 16) {
  let t = from;
  for (; t < from + ms; t += interval) g.sample(workMs, t);
  return t;
}

test("sustained heavy frames step quality down one level at a time", () => {
  const g = new QualityGovernor();
  let t = run(g, 1, 3000, 30);
  assert.equal(g.level, 0, "a short burst changes nothing");
  t = run(g, t, 2500, 30);
  assert.equal(g.level, 1);
  t = run(g, t, 4500, 30);
  assert.equal(g.level, 2);
  run(g, t, 10000, 30);
  assert.equal(g.level, 2, "never below the lowest level");
});

test("a slow frame rate alone (thermal throttling) also counts", () => {
  const g = new QualityGovernor();
  run(g, 1, 6000, 5, 50);
  assert.equal(g.level, 1);
});

test("quality comes back only after a long calm stretch", () => {
  const g = new QualityGovernor(2);
  let t = run(g, 1, 8000, 4);
  assert.equal(g.level, 2, "not yet");
  t = run(g, t, 6000, 4);
  assert.equal(g.level, 1);
  run(g, t, 13000, 4);
  assert.equal(g.level, 0);
});

test("hidden-tab gaps are ignored", () => {
  const g = new QualityGovernor();
  g.sample(5, 1);
  g.sample(5, 5000);
  assert.equal(g.stats.intervalMs, 0);
});

test("framing assistance is part of the synced selection and survives validation", () => {
  const fit = setFit(NO_EFFECT, true);
  assert.equal(normalizeEffect(fit).fit, true, "kept even with no item worn yet");
  assert.equal(normalizeEffect({ items: ["bunny"], fit: "yes" }).fit, undefined, "only a real boolean");
  assert.ok(!sameEffect(normalizeEffect({ items: ["bunny"] }), normalizeEffect({ items: ["bunny"], fit: true })));
  assert.equal(setFit(fit, false).fit, undefined);
});

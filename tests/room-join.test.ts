// Regression tests for "invited partner gets Booth Full". Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAnonymousSessionEnsurer, type AnonymousAuth } from "../lib/supabase/anonymous-session.ts";
import { isInAppBrowser } from "../lib/room/in-app-browser.ts";
import { singleFlight } from "../lib/util/single-flight.ts";

/** Fake auth that behaves like supabase-js on a fresh device: no session yet. */
function freshDeviceAuth() {
  let session: { access_token: string; user: { id: string } } | null = null;
  let signIns = 0;
  const auth: AnonymousAuth = {
    async getSession() {
      await new Promise((r) => setTimeout(r, 5));
      return { data: { session } };
    },
    async signInAnonymously() {
      signIns += 1;
      await new Promise((r) => setTimeout(r, 10));
      session = { access_token: `jwt-${signIns}`, user: { id: `anon-${signIns}` } };
      return { data: { session }, error: null };
    },
  };
  return { auth, signIns: () => signIns };
}

test("REGRESSION: concurrent session checks on a fresh device create ONE anonymous identity", async () => {
  const { auth, signIns } = freshDeviceAuth();
  const ensure = createAnonymousSessionEnsurer(auth);
  // Before the fix, each of these signed in separately: the first identity
  // took the guest seat and the second (the one the page kept) got room_full.
  const results = await Promise.all([ensure(), ensure(), ensure()]);
  assert.equal(signIns(), 1);
  assert.deepEqual(new Set(results.map((r) => r.userId)), new Set(["anon-1"]));
  // A later call reuses the stored session instead of signing in again.
  assert.equal((await ensure()).userId, "anon-1");
  assert.equal(signIns(), 1);
});

test("anonymous sign-in failure maps to anonymous_disabled and can be retried", async () => {
  let attempts = 0;
  const auth: AnonymousAuth = {
    getSession: async () => ({ data: { session: null } }),
    signInAnonymously: async () => {
      attempts += 1;
      return attempts === 1
        ? { data: { session: null }, error: { message: "Anonymous sign-ins are disabled" } }
        : { data: { session: { access_token: "t", user: { id: "u" } } }, error: null };
    },
  };
  const ensure = createAnonymousSessionEnsurer(auth);
  await assert.rejects(ensure(), /anonymous_disabled/);
  assert.equal((await ensure()).userId, "u");
});

test("singleFlight shares one call between concurrent callers and resets after", async () => {
  let calls = 0;
  const run = singleFlight(async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 5));
    return calls;
  });
  assert.deepEqual(await Promise.all([run(), run(), run()]), [1, 1, 1]);
  assert.equal(await run(), 2);
});

test("in-app browsers are detected so guests can switch to Safari/Chrome before joining", () => {
  const ua = {
    instagram:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0",
    messenger:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0]",
    androidWebView:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36",
    safari:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    chrome:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  };
  assert.equal(isInAppBrowser(ua.instagram), true);
  assert.equal(isInAppBrowser(ua.messenger), true);
  assert.equal(isInAppBrowser(ua.androidWebView), true);
  assert.equal(isInAppBrowser(ua.safari), false);
  assert.equal(isInAppBrowser(ua.chrome), false);
});

import { pickSeatedPeer } from "../lib/rtc/peer-selection.ts";

test("a guest whose seat was released is never chosen as the call partner", () => {
  const presences = [
    { userId: "creator", sessionId: "s-creator", onlineAt: 1 },
    { userId: "old-guest", sessionId: "s-old", onlineAt: 3 }, // still connected, seat released
    { userId: "new-guest", sessionId: "s-new", onlineAt: 2 },
  ];
  const seats = new Set(["creator", "new-guest"]);
  assert.equal(pickSeatedPeer(presences, "creator", (u) => seats.has(u))?.sessionId, "s-new");
  // Before seats are known, nobody is trusted.
  assert.equal(pickSeatedPeer(presences, "creator", () => false), null);
  // The guest side sees the creator.
  assert.equal(pickSeatedPeer(presences, "new-guest", (u) => seats.has(u))?.sessionId, "s-creator");
});

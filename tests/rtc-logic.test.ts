// Offline tests for pure Phase 2 logic. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { ClockSync } from "../lib/rtc/clock.ts";
import { DataLink } from "../lib/rtc/data-link.ts";
import { parseRoomHash, inviteUrl } from "../lib/room/invite.ts";
import { roomReducer, INITIAL_ROOM_STATE as initialRoomState } from "../lib/room/room-state.ts";

test("clock sync recovers the offset from the lowest-RTT sample", () => {
  const clock = new ClockSync();
  const trueOffset = 12_345;
  // [sent, rttOut, rttBack]: asymmetric delays add error, the best sample wins
  const samples: Array<[number, number, number]> = [
    [1000, 80, 20],
    [2000, 10, 12],
    [3000, 200, 40],
    [4000, 60, 60],
  ];
  for (const [t0, out, back] of samples) clock.add(t0, t0 + out + trueOffset, t0 + out + back);
  assert.equal(clock.ready, true);
  assert.ok(Math.abs(clock.offset - trueOffset) <= clock.uncertainty, `offset ${clock.offset}`);
  assert.equal(clock.uncertainty, 11);
  clock.add(5000, 0, 4000); // negative RTT ignored
  clock.add(5000, 0, 20_000); // absurd RTT ignored
  assert.equal(clock.uncertainty, 11);
});

test("invite hash parsing rejects malformed ids and tokens", () => {
  const id = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
  const token = "abcDEF0123456789_-xyzABCDEFGH";
  assert.deepEqual(parseRoomHash(new URL(inviteUrl("https://x.test", id, token)).hash), { roomId: id, token });
  assert.deepEqual(parseRoomHash(`#r=${id.toUpperCase()}`), { roomId: id, token: null });
  assert.deepEqual(parseRoomHash("#r=not-a-uuid&t=short"), { roomId: null, token: null });
  assert.deepEqual(parseRoomHash(`#r=${id}&t=${"a".repeat(65)}`), { roomId: id, token: null });
  assert.deepEqual(parseRoomHash(`#r=${id}&t=bad%20token%3Cscript%3E`), { roomId: id, token: null });
});

test("room reducer bumps rev and clamps layouts", () => {
  const s1 = roomReducer(initialRoomState, { type: "set-layout", slot: "left", layout: { x: 5, scale: 99 } } as never);
  assert.equal(s1.rev, initialRoomState.rev + 1);
  assert.ok(s1.layouts.left.x <= 1 && s1.layouts.left.scale < 99);
  const s2 = roomReducer(s1, { type: "replace", state: { ...initialRoomState, rev: 42 } });
  assert.equal(s2.rev, 42);
});

// ---- DataLink over a fake in-memory channel pair ----
class FakeChannel extends EventTarget {
  readyState: RTCDataChannelState = "open";
  binaryType: BinaryType = "arraybuffer";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  peer!: FakeChannel;
  sentFrames = 0;
  send(data: string | ArrayBuffer) {
    this.sentFrames += 1;
    const copy = typeof data === "string" ? data : data.slice(0);
    queueMicrotask(() => this.peer.dispatchEvent(new MessageEvent("message", { data: copy })));
  }
  close() {
    for (const ch of [this, this.peer]) {
      ch.readyState = "closed";
      ch.dispatchEvent(new Event("close"));
    }
  }
}
function pair() {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  return [a, b] as const;
}

test("data link transfers large blobs intact, in order, with acks", async () => {
  const [a, b] = pair();
  const received: Array<{ meta: unknown; bytes: Uint8Array }> = [];
  const messages: unknown[] = [];
  const done = new Promise<void>((resolve) => {
    new DataLink(b as unknown as RTCDataChannel, {
      onMessage: (m) => messages.push(m),
      onBlob: (meta, blob) => {
        const entry = { meta, bytes: new Uint8Array() };
        received.push(entry); // arrival order, recorded synchronously
        void blob.arrayBuffer().then((buf) => {
          entry.bytes = new Uint8Array(buf);
          if (received.every((r) => r.bytes.length) && received.length === 2) resolve();
        });
      },
    });
  });
  const sender = new DataLink(a as unknown as RTCDataChannel, { onMessage: () => {}, onBlob: () => {} });
  const big = new Uint8Array(300_001).map((_, i) => (i * 31) % 251);
  const small = new Uint8Array([1, 2, 3]);
  const t1 = sender.sendBlob({ kind: "shot", index: 0 }, new Blob([big], { type: "image/png" }));
  sender.send({ t: "ping" });
  const t2 = sender.sendBlob({ kind: "shot", index: 1 }, new Blob([small]));
  await Promise.all([t1, t2, done]);
  assert.deepEqual(received.map((r) => r.meta), [{ kind: "shot", index: 0 }, { kind: "shot", index: 1 }]);
  assert.deepEqual(received[0].bytes, big);
  assert.deepEqual(received[1].bytes, small);
  assert.deepEqual(messages, [{ t: "ping" }]);
  assert.ok(a.sentFrames > 300_001 / (16 * 1024), "chunked");
});

test("data link rejects pending transfers when the channel closes", async () => {
  const [a] = pair();
  a.peer.send = () => {}; // peer never acks
  a.send = function (this: FakeChannel) {} as FakeChannel["send"];
  const link = new DataLink(a as unknown as RTCDataChannel, { onMessage: () => {}, onBlob: () => {} });
  const p = link.sendBlob({}, new Blob([new Uint8Array(10)]));
  setTimeout(() => a.close(), 10);
  await assert.rejects(p, /closed/);
});

// ---- joinPrivateChannel retry behaviour with a fake Supabase client ----
import { joinPrivateChannel } from "../lib/rtc/realtime-join.ts";

function fakeSupabase(outcomes: string[]) {
  const log: string[] = [];
  let joins = 0;
  const client = {
    realtime: {
      connect: () => log.push("connect"),
      setAuth: async () => {
        log.push("auth");
      },
    },
    channel: (topic: string, opts: { config: { private?: boolean } }) => {
      log.push(`channel:${topic}:private=${opts.config.private}`);
      return {
        subscribe(cb: (status: string, err?: Error) => void) {
          const outcome = outcomes[Math.min(joins++, outcomes.length - 1)];
          queueMicrotask(() => cb(outcome, outcome === "SUBSCRIBED" ? undefined : new Error("Unauthorized")));
          return this;
        },
      };
    },
    removeChannel: async () => {
      log.push("remove");
    },
  };
  return { client: client as never, log };
}

test("private join retries a transient refusal and authenticates before each join", async () => {
  const { client, log } = fakeSupabase(["CHANNEL_ERROR", "SUBSCRIBED"]);
  const result = await joinPrivateChannel(client, "room:x", { retryDelays: [1, 1, 1] });
  assert.equal(result.status, "SUBSCRIBED");
  assert.equal(result.attempts, 2);
  assert.deepEqual(log, ["connect", "auth", "channel:room:x:private=true", "remove", "connect", "auth", "channel:room:x:private=true"]);
});

test("private join gives up on persistent refusal", async () => {
  const { client, log } = fakeSupabase(["CHANNEL_ERROR"]);
  const result = await joinPrivateChannel(client, "room:x", { retryDelays: [1, 1] });
  assert.equal(result.status, "CHANNEL_ERROR");
  assert.equal(result.attempts, 3);
  assert.equal(log.filter((l) => l === "remove").length, 3);
});

test("private join stops when cancelled", async () => {
  const { client } = fakeSupabase(["CHANNEL_ERROR"]);
  let cancelled = false;
  const result = await joinPrivateChannel(client, "room:x", {
    retryDelays: [5, 5],
    onRetry: () => {
      cancelled = true;
    },
    isCancelled: () => cancelled,
  });
  assert.equal(result.status, "CANCELLED");
});

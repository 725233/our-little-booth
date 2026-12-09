// Live integration test against YOUR Supabase project (migration applied,
// anonymous sign-ins enabled, Realtime "Allow public access" OFF).
// It creates 4 anonymous users and one room, then deletes the room.
// Credentials are read from .env.local and never printed.
//   npm run test:rooms
import { createClient } from "@supabase/supabase-js";
import { joinPrivateChannel } from "../lib/rtc/realtime-join.ts";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !/^https?:\/\//.test(url) || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local first.");
  process.exit(1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✔" : "✖"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};
const errText = (e) => (e ? `${e.code ?? ""} ${e.message ?? ""}`.trim() : "no error");

async function user(label) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw new Error(`${label}: anonymous sign-in failed (${errText(error)}). Enable anonymous sign-ins.`);
  // Same as the app (ensureAnonymousSession): let realtime pull the session JWT.
  await client.realtime.setAuth();
  return { client, id: data.user.id };
}

// Uses the app's own join routine (lib/rtc/realtime-join.ts).
async function subscribe(client, topic, label) {
  const result = await joinPrivateChannel(client, topic, {
    config: { broadcast: { self: false, ack: true } },
    onRetry: (attempt, status, error) => console.log(`  ↻ ${label}: retry ${attempt} after ${status} ${error}`),
  });
  return { channel: result.channel, status: result.status, detail: result.status === "SUBSCRIBED" ? `attempts: ${result.attempts}` : result.error };
}

const one = (data) => (Array.isArray(data) ? data[0] : data);
let roomId = null;
let alice;
const extraRooms = []; // [{ client, roomId }] to clean up
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GRACE_MS = 90_000 + 4_000; // guest seat grace (SQL) + margin
try {
  alice = await user("alice");
  const bob = await user("bob");
  const carol = await user("carol");
  const mallory = await user("mallory");

  const created = await alice.client.rpc("create_room");
  check("creator can create a room", !created.error, errText(created.error));
  const room = one(created.data);
  roomId = room.room_id;
  check("invite token is high-entropy", /^[A-Za-z0-9_-]{32}$/.test(room.invite_token));

  const badToken = await bob.client.rpc("join_room", { p_room_id: roomId, p_token: "x".repeat(32) });
  check("wrong token is rejected", badToken.error?.message === "invite_invalid", errText(badToken.error));

  const noToken = await bob.client.rpc("join_room", { p_room_id: roomId, p_token: null });
  check("joining without a token is rejected", noToken.error?.message === "invite_invalid", errText(noToken.error));

  const joined = await bob.client.rpc("join_room", { p_room_id: roomId, p_token: room.invite_token });
  check("partner joins with the invite", !joined.error && one(joined.data)?.slot === "right", errText(joined.error));

  const again = await bob.client.rpc("join_room", { p_room_id: roomId, p_token: null });
  check("rejoin is idempotent for members", !again.error && one(again.data)?.slot === "right", errText(again.error));

  const full = await carol.client.rpc("join_room", { p_room_id: roomId, p_token: room.invite_token });
  check("third person gets room_full", full.error?.message === "room_full", errText(full.error));

  const memberRead = await bob.client.from("rooms").select("id").eq("id", roomId);
  check("members can read their room", memberRead.data?.length === 1, errText(memberRead.error));
  const outsiderRead = await mallory.client.from("rooms").select("id, invite_token_hash").eq("id", roomId);
  check("outsiders cannot read the room", !outsiderRead.data?.length, errText(outsiderRead.error));
  const members = await mallory.client.from("room_members").select("user_id").eq("room_id", roomId);
  check("outsiders cannot list members", !members.data?.length, errText(members.error));

  const write = await mallory.client.from("rooms").update({ expires_at: new Date().toISOString() }).eq("id", roomId);
  const stillThere = await alice.client.from("rooms").select("expires_at").eq("id", roomId);
  check("direct table writes are blocked", Boolean(write.error) || new Date(one(stillThere.data).expires_at) > new Date(), errText(write.error));

  const rotate = await bob.client.rpc("rotate_invite", { p_room_id: roomId });
  check("only the creator can rotate the invite", Boolean(rotate.error), errText(rotate.error));

  // Realtime: private channel, members only.
  const topic = `room:${roomId}`;
  const a = await subscribe(alice.client, topic, "alice");
  const b = await subscribe(bob.client, topic, "bob");
  check("members can join the private channel", a.status === "SUBSCRIBED" && b.status === "SUBSCRIBED", `${a.status}/${b.status} ${a.detail} ${b.detail}`);
  if (a.channel && b.channel) {
    const got = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 8000);
      b.channel.on("broadcast", { event: "signal" }, ({ payload }) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
    await a.channel.send({ type: "broadcast", event: "signal", payload: { hello: "bob" } });
    check("broadcast reaches the partner", (await got)?.hello === "bob");
  } else {
    check("broadcast reaches the partner", false, "skipped: a member could not join");
  }

  const m = await subscribe(mallory.client, topic, "mallory");
  check("outsiders are refused by the private channel", m.status !== "SUBSCRIBED", `${m.status} ${m.detail}`);

  for (const c of [a, b, m]) if (c.channel) await c.channel.unsubscribe();

  // ------------------------------------------------------------------
  // REGRESSION: "the invited partner gets Booth Full"
  // ------------------------------------------------------------------
  console.log("\n— regression: invited partner must not get 'room full' —");

  const own = await alice.client.rpc("join_room", { p_room_id: roomId, p_token: room.invite_token });
  check("creator opening their own invite link keeps the creator seat", !own.error && one(own.data)?.slot === "left", errText(own.error));
  const dupes = await Promise.all([1, 2, 3].map(() => bob.client.rpc("join_room", { p_room_id: roomId, p_token: room.invite_token })));
  check("repeated/concurrent joins by the same person all keep one seat", dupes.every((d) => !d.error && one(d.data)?.slot === "right"), dupes.map((d) => errText(d.error)).join(","));
  const seats = await alice.client.from("room_members").select("user_id, slot").eq("room_id", roomId);
  check("no duplicate memberships (exactly 2 seats, creator left)", seats.data?.length === 2 && seats.data.some((r) => r.user_id === alice.id && r.slot === "left"), JSON.stringify(seats.data?.map((r) => r.slot)));

  const probe = await alice.client.rpc("touch_room", { p_room_id: roomId });
  const migrated = !(probe.error && /touch_room|PGRST202|function/i.test(probe.error.message ?? ""));
  // The 90s window comes from migration 20261211120000; with only the earlier
  // migration the window is 30s and these checks still hold.
  if (!migrated) {
    check("guest-seat recovery migration (20261210120000) is applied", false, "touch_room() missing — apply the migration, then rerun");
  } else {
    check("members can send a heartbeat", probe.data === true, errText(probe.error));

    // Room 2: a stray identity grabs the seat first (link scanner, in-app
    // browser, second device…) and then goes silent. Two newcomers race.
    const partner = await user("partner");
    const stray = await user("stray");
    const r2 = one((await alice.client.rpc("create_room")).data);
    extraRooms.push({ client: alice.client, roomId: r2.room_id });
    const race = await Promise.all(
      [stray, partner].map((u) => u.client.rpc("join_room", { p_room_id: r2.room_id, p_token: r2.invite_token })),
    );
    const winners = race.filter((r) => !r.error);
    check("two different newcomers racing: exactly one gets the seat", winners.length === 1 && race.some((r) => r.error?.message === "room_full"), race.map((r) => errText(r.error)).join(" | "));
    const [holder, latecomer] = race[0].error ? [partner, stray] : [stray, partner];
    const blocked = await latecomer.client.rpc("join_room", { p_room_id: r2.room_id, p_token: r2.invite_token });
    check("an active guest seat is not taken (strict two-person limit)", blocked.error?.message === "room_full", errText(blocked.error));

    // Room 3: an ACTIVE guest who keeps sending heartbeats.
    const r3 = one((await carol.client.rpc("create_room")).data);
    extraRooms.push({ client: carol.client, roomId: r3.room_id });
    const guestJoin = await bob.client.rpc("join_room", { p_room_id: r3.room_id, p_token: r3.invite_token });
    check("room 3: guest joins", !guestJoin.error && one(guestJoin.data)?.slot === "right", errText(guestJoin.error));
    const lastSeen = async () =>
      one((await bob.client.from("room_members").select("last_seen_at").eq("room_id", r3.room_id).eq("user_id", bob.id)).data)?.last_seen_at;
    const seenAtJoin = await lastSeen();
    // NOTE: supabase-js queries are lazy — they only run when awaited/then'd.
    // The previous version used `void client.rpc(...)`, which never sent a
    // single heartbeat, so the "active" guest was really abandoned.
    const beats = [];
    const beat = setInterval(() => {
      beats.push(Promise.resolve(bob.client.rpc("touch_room", { p_room_id: r3.room_id })).then((r) => r.data === true));
    }, 15_000); // same cadence as the app

    console.log(`  … waiting ${Math.round(GRACE_MS / 1000)}s so the silent seat in room 2 counts as abandoned`);
    await sleep(GRACE_MS);
    clearInterval(beat);
    const beatResults = await Promise.all(beats);
    check("heartbeats are delivered and accepted", beatResults.length >= 5 && beatResults.every(Boolean), `${beatResults.filter(Boolean).length}/${beatResults.length} ok`);
    const seenNow = await lastSeen();
    check("heartbeats advance last_seen_at", Boolean(seenAtJoin && seenNow && new Date(seenNow) > new Date(seenAtJoin)), `${seenAtJoin} → ${seenNow}`);

    // Abandoned seat → the invite holder can take it.
    const reclaim = await latecomer.client.rpc("join_room", { p_room_id: r2.room_id, p_token: r2.invite_token });
    check("REGRESSION: invited partner can take an abandoned seat", !reclaim.error && one(reclaim.data)?.slot === "right", errText(reclaim.error));
    const strayTouch = await holder.client.rpc("touch_room", { p_room_id: r2.room_id });
    check("the abandoned identity learns it lost the seat", strayTouch.data === false, errText(strayTouch.error));
    const strayBack = await holder.client.rpc("join_room", { p_room_id: r2.room_id, p_token: null });
    check("the abandoned identity cannot re-enter without the invite", strayBack.error?.message === "invite_invalid", errText(strayBack.error));
    const creatorSeat = await alice.client.rpc("join_room", { p_room_id: r2.room_id, p_token: null });
    check("a silent creator is never displaced", !creatorSeat.error && one(creatorSeat.data)?.slot === "left", errText(creatorSeat.error));
    const noToken = await mallory.client.rpc("join_room", { p_room_id: r2.room_id, p_token: null });
    check("outsiders without the invite still cannot get in", noToken.error?.message === "invite_invalid", errText(noToken.error));
    const r2seats = await alice.client.from("room_members").select("slot").eq("room_id", r2.room_id);
    check("room 2 still has exactly two seats", r2seats.data?.length === 2, JSON.stringify(r2seats.data));

    // Active guest keeps their seat even after the grace period.
    const intruder = await mallory.client.rpc("join_room", { p_room_id: r3.room_id, p_token: r3.invite_token });
    check("an active (heartbeating) guest is never displaced", intruder.error?.message === "room_full", errText(intruder.error));
    const notCreator = await bob.client.rpc("release_guest_seat", { p_room_id: r3.room_id });
    check("only the creator can free the guest seat", Boolean(notCreator.error), errText(notCreator.error));
    const freed = await carol.client.rpc("release_guest_seat", { p_room_id: r3.room_id });
    check("creator can free the guest seat", freed.data === true, errText(freed.error));
    const afterFree = await mallory.client.rpc("join_room", { p_room_id: r3.room_id, p_token: r3.invite_token });
    check("the invite holder can join a freed seat", !afterFree.error && one(afterFree.data)?.slot === "right", errText(afterFree.error));
    const bobGone = await bob.client.rpc("touch_room", { p_room_id: r3.room_id });
    check("the released guest is no longer a member", bobGone.data === false, errText(bobGone.error));
    const bobView = await bob.client.from("room_members").select("user_id").eq("room_id", r3.room_id);
    check("a released guest can no longer see who holds the seats (so the booth drops their call)", !bobView.data?.length, errText(bobView.error));
    const carolView = await carol.client.from("room_members").select("user_id").eq("room_id", r3.room_id);
    const seated = new Set((carolView.data ?? []).map((r) => r.user_id));
    check("the creator sees the new guest seated and the released guest gone", seated.has(mallory.id) && !seated.has(bob.id), errText(carolView.error));
  }
} catch (error) {
  failures += 1;
  console.error("✖", error instanceof Error ? error.message : error);
} finally {
  for (const extra of extraRooms) await extra.client.rpc("leave_room", { p_room_id: extra.roomId });
  if (roomId && alice) {
    const left = await alice.client.rpc("leave_room", { p_room_id: roomId });
    check("creator leaving deletes the room", !left.error, errText(left.error));
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll room checks passed");
process.exit(failures ? 1 : 0);

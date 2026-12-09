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
} catch (error) {
  failures += 1;
  console.error("✖", error instanceof Error ? error.message : error);
} finally {
  if (roomId && alice) {
    const left = await alice.client.rpc("leave_room", { p_room_id: roomId });
    check("creator leaving deletes the room", !left.error, errText(left.error));
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll room checks passed");
process.exit(failures ? 1 : 0);

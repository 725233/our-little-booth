// Read-only probe: is the private-rooms migration applied? Creates no users or rows.
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const table = await db.from("rooms").select("id").limit(1);
console.log("rooms table:", table.error ? `${table.error.code ?? "?"} ${table.error.message}` : `reachable (${table.data.length} visible rows; RLS should make this 0)`);
const fn = await db.rpc("create_room");
console.log("create_room as anon:", fn.error ? `${fn.error.code ?? "?"} ${fn.error.message}` : "UNEXPECTED SUCCESS");

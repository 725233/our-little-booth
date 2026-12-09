// Minimal .env.local loader for local scripts. Never prints values.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function loadEnv(file = new URL("../.env.local", import.meta.url)) {
  let text = "";
  try {
    text = readFileSync(fileURLToPath(file), "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

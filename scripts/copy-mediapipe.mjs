// Copies the MediaPipe Tasks Vision WASM runtime into public/ so background
// removal runs entirely from this app's own origin (no third-party CDN).
// Runs automatically on postinstall, predev and prebuild.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = join(root, "public", "mediapipe", "wasm");

if (!existsSync(from)) {
  console.warn("[copy-mediapipe] @mediapipe/tasks-vision not installed; skipping.");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  cpSync(join(from, file), join(to, file));
}
console.log("[copy-mediapipe] WASM runtime copied to public/mediapipe/wasm");

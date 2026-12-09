# Project status — Our Little Booth

Private virtual photobooth for two. Next.js 16.5 (App Router), TypeScript, Tailwind v4, Supabase, WebRTC, MediaPipe, Three.js.
Prod: https://our-little-booth-eight.vercel.app

## Architecture
- **Scene:** `useBoothScene` rAF loop → `VideoFeed` per participant (mirrored frame → segmentation cutout + placed AR overlay) → `compositor` on a 1200×800 stage.
  - Placeholders are flagged layers: drawn under real people, never captured (`captureParticipant` → null; `captureShot` leaves the slot as empty background).
  - Captured cutouts are flattened with headroom; `content` rect says where the camera image sits (sent in the `layer` blob meta, validated by `sanitizeContent`).
- **Rooms:** Supabase anonymous auth, `SECURITY DEFINER` RPCs and RLS; a private Realtime channel `room:<uuid>` for signalling; WebRTC data channel for sync and photos.
  - The creator is the "authority": it composes the canonical shots and strip, so both downloads are identical.
  - The guest seat is kept alive by a heartbeat; an abandoned seat can be reclaimed after 90 s.
- **Shared state:** `RoomState` (background, layouts, effects, rev) via `roomReducer` and `room-channel.ts`. Each person edits only their own effect.
- **AR effects** (`lib/effects/`):
  - Rendered on each device for both people, never baked into the WebRTC video.
  - One Face Landmarker per stream (VIDEO mode, GPU first); one shared Three.js renderer.
  - The renderer draws only the rect around the character (rotated model bounds), which may extend past the frame (≤50% headroom). The overlay is baked into the opaque frame, but kept beside the cutout so the compositor can draw it past the camera frame's edges.
  - Adaptive render scale: CPU timing every render, a GPU-synced sample (1-px readPixels) every 12th, plus frame interval. Step 0.15, min 0.5.
  - `lib/mediapipe-logs.ts` routes TFLite "INFO: …" stderr lines to console.debug (they were the dev overlay's "1 Issue").
  - Loaded lazily via `effects-store`; engines are freed 15 s after the last user (grace period). Dev-only diagnostics are at `window.__olbEffects`.
  - **Selection** (`catalog.ts`): `{items, color, colorAmount, beauty{smooth,glow,warm}}`, validated by `normalizeEffect` (legacy `{look}` accepted). One item per slot (head/hair/eyes/mouth/cheeks/hearts/sparkles); fruits block `hair`; a newly picked item replaces conflicts.
  - **3D fruits** (`models/strawberry.ts`, `models/fruits.ts`): each with its own geometry and face-opening style. **2D overlays** (`overlays-2d.ts`): canvas drawing in the head plane from the pose quaternion and Face Mesh feature landmarks; hearts and sparkles animate every frame.
  - **Grade** (`grade-shader.ts`): one GPU pass on the shared renderer. It uses the studio filter params, skin-only bilateral smoothing inside the face ellipse, a diffusion glow (highlight-only bloom, brightness lift capped at +5%) and a warm tint. It is applied to the frame before the cutout and to the overlay, so photos match the live view.
  - **2D fallbacks** (`fruits-2d.ts`, `Canvas2DRenderer`): flat fruit hoods plus canvas-filter colour, warm and glow (no smoothing). Used for the whole runtime when WebGL is missing or the GPU context is lost, and per feed when a GPU stays too slow at render scale 0.5 for 3 settle windows.
  - **Framing assistance**: `selection.fit` (synced). `VideoFeed` eases extra headroom above the image (content rect with y < 0), so the compositor zooms the person out until the tallest effect fits (≤35% of frame height). Captures keep the same zoom.
- **Performance** (Phase 4C):
  - `VideoFeed` processes only new camera frames (`requestVideoFrameCallback`; reprocesses after 250 ms or on a settings change). Animated effects run at the camera's frame rate.
  - `lib/scene/quality.ts` `QualityGovernor` watches sustained frame work and interval. Level 1: segmentation and tracking at most every 2nd frame. Level 2: 640 px working frame. Down after 4 s hot, up after 12 s calm. Coarse-pointer devices start at level 1.
  - Hoods are built and compiled in idle time after the engines load, not all upfront.
  - Segmentation uses the landscape selfie model (256×144) for landscape frames (far less shoulder leakage) and lazily loads the square one for portrait frames. Mask sides are feathered 4 px.
  - `/models` and `/mediapipe` are cached for 7 days with stale-while-revalidate (`next.config.ts`).

## Completed
- Phases 1, 1.5 and 2: solo booth, background removal, private rooms, synced capture, identical strips.
- Room fixes: Realtime CHANNEL_ERROR, "booth full", guest-seat lock (migrations up to `20261211120000_guest_seat_lock.sql`).
- **Phase 4A:** effects infrastructure, procedural 3D strawberry, effects panel, room sync, photo integration.
  - Offline tests: 34 passing.
  - Simulated-webcam test: `scripts/test-effects-visual.mjs` (artifacts in the gitignored `test-results/phase4a/`; `OLB_TEST_OUT` picks another folder).
- **Phase 4A refinement:** smaller, rounder strawberry (max radius 0.8 face widths vs 1.08, rounded base), matte velvety skin, golden-angle seeds, broad rounded draping leaves, softer lighting, natural face-window lip; headroom, placeholder z-order/export, GPU-aware quality, console noise fixed. 39 tests.
- **Phase 4B:** blueberry, peach, avocado, banana; bunny, kitty, puppy, bear; hearts, heart crown, blush, sparkles, ribbons; sunglasses, round glasses, moustache, crown; skin smoothing, soft glow, warm light (sliders); Film/Peach/Dreamy/Vintage/B&W with strength. Every effect has an SVG thumbnail, and compatible effects combine. 48 tests.
- **Phase 4C:** softer glow and warm light, framing assistance, segmentation fix, blueberry/banana/crown polish, new-frame gating, quality governor, 2D fallbacks, idle model prep, asset caching, larger touch targets on coarse pointers, `roundRect` shim (Safari < 16). 56 tests.

## Simulated-webcam results (Intel UHD integrated GPU, headless Chrome)
- Tracking: 99.8% of frames detected (misses only at hard cuts in the test clip). Range: roll −23°…+18°, yaw ≤11°, face width 112–216 px.
- After refinement (`test-results/phase4a-refine/screenshots/`): backdrop + strawberry 41–43 fps; original camera + strawberry 87–89; backdrop alone 85–93. GPU-synced render cost ≈2.7 ms, scale stays 1.0. First effect 3.3–3.6 s. No console errors.
- Phase 4B: contact sheet of every effect and 6 combinations at `test-results/phase4b/contact-sheet.png` (`--contact`). Combo 41.7 fps; regression (`phase4b/regression`): backdrop + strawberry 46 fps, original camera 85, 4-shot strip exported, no errors.
- Original 4A run: `test-results/phase4a/screenshots/`.

## Phase 4C results (`test-results/phase4c/`)
- **Simulated (headless Chrome, Intel UHD, fake webcam clip):**
  - Regression (`regression/`): backdrop alone 141 fps (was 67), backdrop + strawberry 76 fps (was 46), original camera + strawberry 128 fps (was 85). 4-shot strip exported, no errors. First effect 3.2 s.
  - Contact sheet (`contact-sheet.png`): 34 entries, including 3 framing-assist cases. Combo 84 fps (was 42).
  - Memory: JS heap 18.5 MB after the sheet and 18.3 MB after 18 effect switches; 16.2 MB after engine release. Three.js counts stay flat (33 geometries, 10 textures, 9 programs).
  - Two-person room, 2 isolated browser contexts (`scripts/test-room-effects.mjs`, `room/`): sync, independent and combined selections, both devices render both people, an 8 s offline blip, reload (state restored), byte-identical strips. All 13 checks pass. 1 room per run.
- **Emulated mobile** (`--mobile`: 390×844, touch, Android UA, 4× CPU throttle): no horizontal overflow; all controls ≥32 px on the production build (`mobile-prod/`). 64–74 fps; governor at level 1, render scale 0.7.
- **Not tested on real devices**: no physical iPhone or Android device, no Safari or WebKit engine (code review only), no real thermal throttling, no two physical devices on separate networks.

## Pending / known issues
- Awaiting the user's visual sign-off on the Phase 4C contact sheet.
- Without "Fit effects in frame", tall effects can still be clipped by the photo's top edge (by design: it's opt-in).
- The test clip has dark foreground objects (bottom right) that segmentation keeps as "person"; that is a model limitation.
- In `next dev`, newly added Tailwind classes (`pointer-coarse:`) didn't reach the CSS until a restart; production builds are correct.
- The MediaPipe WASM runtime is about 15 MB (4–5 MB compressed): the main first-load cost, cached afterwards.
- Clipping now happens only at the photo's own edges (or the half boundary in original-camera mode); unavoidable.
- Room mode: both devices must run this build (older clients ignore `fit` and could misplace a padded layer).
- Not yet tested: large yaw (over 30°), real iOS/Android devices, Safari, two physical devices.

## Critical decisions
- Effects render on the receiver side so background removal never clips a costume and nothing is applied twice.
- Models are self-hosted in `public/models` (no CDN). No paid APIs.
- Nothing is committed or pushed without the user's request.

# Our Little Booth

A private virtual photobooth for two. *Different places. Same moment.*

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in Supabase (and optionally TURN) values
npm run dev
```

Open http://localhost:3000. Camera access needs `localhost` or HTTPS. The solo booth (`/booth`) works without any
configuration; private rooms (`/room`) need Supabase. See [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).

```bash
npm test               # offline logic tests (clock sync, data channel transfer, invites, room state)
npm run check:migration  # read-only: is the SQL migration applied?
npm run test:rooms     # live checks against your Supabase project
```

## Phase 1

- Landing page (`/`) and booth (`/booth`)
- Local webcam with graceful permission/error handling
- Shared-clock countdown: 5 seconds before each of 4 shots, with flash and shutter sound
- Every shot composites both people side by side (the partner is a labelled placeholder until WebRTC)
- Canvas-rendered 1200 × 3426 four-cut strip with frames, filters, stickers, caption and date
- Animated printing and local PNG download. Photos stay in memory and are never uploaded.

## Shared backdrop (background removal)

- Person segmentation runs in the browser with MediaPipe Tasks Vision (selfie segmenter, GPU with CPU fallback).
- The model (`public/models/selfie_segmenter.tflite`) and WASM runtime are served from this app; the runtime is copied
  into `public/mediapipe/` by `scripts/copy-mediapipe.mjs` on install/dev/build (gitignored).
- Both participants are composited onto one 1200 × 800 scene; photos are snapshots of that scene.
- If the model can't load, the booth falls back to the original cameras.

## Structure

```
app/                 routes (landing, booth)
components/booth     camera panel, remote placeholder, countdown, shot tray
components/strip     studio, printer animation, customization controls
components/landing   hero, sample strips, how it works
hooks/               useCamera, useShotSequence
lib/booth            config, schedule (timestamp-driven), sound
lib/room             shared room state (background + layouts) and RoomChannel
lib/scene            backgrounds, participant feeds, compositor
lib/segmentation     MediaPipe person segmenter + ref-counted store
lib/strip            themes, filters, stickers, shapes, renderStrip
```

## Phase 2: private rooms for two

- `/room` creates a private booth and an invitation link (`/room#r=<id>&t=<token>`). The token sits in the URL
  fragment, is stored only as a SHA-256 hash, and expires with the room after 24 hours. Rooms hold at most two people.
- Identity: Supabase anonymous sign-in. Access: RLS plus `SECURITY DEFINER` functions; no service role key.
- Signalling: a private Supabase Realtime channel (`room:<uuid>`) restricted to the room's two members.
- Media: WebRTC with perfect negotiation, STUN plus short-lived TURN credentials from `/api/turn`, ICE restarts on
  failure, and mic/camera toggles.
- Shared scene: both people are segmented locally and placed on one backdrop. Background, positions, scale and mirror are synced.
  A custom background is sent to the partner only after you agree in a consent dialog.
- Synchronised session: both press "ready". The room creator picks a start time on its own clock, and the partner
  converts it with an NTP-style offset. Countdown, flash and shutter fire together.
- Identical photos: at each shot the partner sends a full-quality frame of themselves. The creator composites the
  canonical photo and sends it back losslessly, so both strips and both PNGs are the same.
- Nothing is uploaded or stored on a server. Photos exist only in the two browsers' memory.

```
app/room             private room page (static; reads the URL fragment)
app/api/turn         short-lived TURN credentials (JWT-verified)
components/room      gate, room booth, invite card, call controls, consent dialog
lib/rtc              RoomConnection (signalling + RTCPeerConnection), DataLink, ClockSync, ICE config
lib/room             room API (RPC), invite links, protocol, image codec
supabase/migrations  tables, RLS, functions, Realtime policies
```

## Phase 4A: live AR effects (strawberry)

- An Effects button in the toolbar opens a picker with categories, thumbnails, a selected indicator and
  "Remove all effects". Each person picks their own look. Their choice is synced in the shared room state, so both
  people see each other's effect.
- The flagship look is an original, fully procedural 3D strawberry hood:
  - a lathe-turned body with painted albedo and bump maps;
  - instanced seeds sitting in dimples;
  - draped sepals and a stem that sways with head movement.
  The face shows through a feathered window cut from the live face outline, so the person's real features and
  expressions stay visible.
- Face tracking uses MediaPipe Face Landmarker (`public/models/face_landmarker.task`, served from this app) in VIDEO
  mode, one instance per video stream. Rendering uses Three.js: one shared WebGL renderer, orthographic, in frame pixels.
- All processing happens in the browser. No video or face data is uploaded.
- Where effects are applied: each device renders both people's looks on its own canvas. Effects are never baked into
  the WebRTC video, which keeps the partner's video clean for background removal.
  - Per frame, segmentation and tracking read the clean frame.
  - The cutout is built from the clean frame, and the overlay is then drawn exactly once onto the frame and once onto
    the cutout. A costume can extend past the person's silhouette without being cut away.
- Photos: captured layers already contain the effect. The room creator composes the partner's own layer as-is, so
  effects are never applied twice, and both strips stay identical.
- Performance:
  - Three.js and the tracker load lazily, only when an effect is chosen (the panel prefetches them).
  - The overlay is re-rendered only when tracking produced a new pose.
  - Tracking rate and render scale adapt to device cost, and phones use a lighter render path.
  - A tracker is released after 20 s without use.
- Robustness:
  - One-Euro smoothing removes jitter while talking.
  - On a brief tracking loss the last pose is held, then the effect fades out and fades back in when the face returns.
  - If WebGL is unavailable or the GPU context is lost, effects turn off with a message, and your own selection is
    cleared so your partner never sees a look your photos won't have.

```
lib/effects          catalog (looks + validation), face-pose (pose maths, smoothing), face-tracker (MediaPipe),
                     character-renderer + models/strawberry (Three.js), face-effect-layer (per feed), effects-store
components/booth     effects-panel (picker + toolbar button), effect-thumbnail
```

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

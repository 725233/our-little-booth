"use client";

import { Aperture, Check, Images, LogOut, Move, RefreshCw, X } from "lucide-react";
import {
  addTransitionType,
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { BackgroundPicker } from "@/components/booth/background-picker";
import { BoothHeader } from "@/components/booth/booth-header";
import { BoothStage, type StageStatus } from "@/components/booth/booth-stage";
import { CameraPrompt } from "@/components/booth/camera-prompt";
import { CountdownOverlay } from "@/components/booth/countdown-overlay";
import { EffectsButton, EffectsPanel } from "@/components/booth/effects-panel";
import { PositionControls } from "@/components/booth/position-controls";
import { ShotTray } from "@/components/booth/shot-tray";
import { PageTransition } from "@/components/page-transition";
import { OptionGroup } from "@/components/strip/option-group";
import { DEFAULT_STRIP_DESIGN, StripStudio } from "@/components/strip/strip-studio";
import { Button } from "@/components/ui/button";
import { useBoothScene } from "@/hooks/useBoothScene";
import { useCamera } from "@/hooks/useCamera";
import { useCustomBackgrounds } from "@/hooks/useCustomBackgrounds";
import { useFaceEffects } from "@/hooks/useFaceEffects";
import { useRoomConnection } from "@/hooks/useRoomConnection";
import { useRoomState } from "@/hooks/useRoomState";
import { useSegmenter } from "@/hooks/useSegmenter";
import { useShotSequence } from "@/hooks/useShotSequence";
import { SHOT_COUNT } from "@/lib/booth/config";
import { playShutter, playTick, unlockAudio } from "@/lib/booth/sound";
import { describeItems, hasActiveEffect, loadingCopy, NO_EFFECT } from "@/lib/effects/catalog";
import { loadCanvasFonts } from "@/lib/canvas";
import { canvasToBlob, decodeToCanvas, encodeLayer, encodeShot } from "@/lib/room/image-codec";
import type { BlobMeta, PeerMessage, SharedSession } from "@/lib/room/protocol";
import { createRoomChannel } from "@/lib/room/room-channel";
import { normalizeRoomState, type Slot } from "@/lib/room/room-state";
import type { BackgroundSelection } from "@/lib/scene/backgrounds";
import { type CapturedLayer, composeShot, resolveBackground, sanitizeContent } from "@/lib/scene/compositor";
import type { ParticipantFeed } from "@/lib/scene/feeds";
import { VideoFeed } from "@/lib/scene/video-feed";
import { applyFilter, getFilter } from "@/lib/strip/filters";
import { downloadCanvasPng, formatStripDate, renderStrip, type StripDesign } from "@/lib/strip/renderStrip";
import { CallControls } from "./call-controls";
import { ConnectionPill } from "./connection-pill";
import { ConsentDialog } from "./consent-dialog";
import { InviteCard } from "./invite-card";
import { PartnerAudio } from "./partner-audio";
import { PartnerBubble } from "./partner-bubble";

type Phase = "shoot" | "developing" | "studio";

/** How long the authority waits for the partner's own layer before using its received video. */
const LAYER_WAIT_MS = 6000;
/** How long the guest waits for canonical photos before composing locally. */
const DEVELOP_TIMEOUT_MS = 25_000;
const STRIP_REQUEST_TIMEOUT_MS = 20_000;
/** Lead time between "both ready" and the first countdown second. */
const START_LEAD_MS = 3500;

const ORIGINAL: BackgroundSelection = { kind: "original" };
const SLOTS: Slot[] = ["left", "right"];
const empty = (): (HTMLCanvasElement | null)[] => Array.from({ length: SHOT_COUNT }, () => null);

interface ShotCapture {
  own: CapturedLayer | null;
  /** The partner's own full-quality layer, sent to the authority. */
  partner: CapturedLayer | null;
  /** The partner as seen in the received video (fallback). */
  remote: CapturedLayer | null;
  ownCaptured: boolean;
  done: boolean;
}

function isCoarse(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
}

export function RoomBooth({
  roomId,
  userId,
  slot,
  isAuthority,
  onLeave,
}: {
  roomId: string;
  userId: string;
  slot: Slot;
  isAuthority: boolean;
  onLeave: () => void;
}) {
  const partnerSlot: Slot = slot === "left" ? "right" : "left";
  const camera = useCamera({ audio: true, lightweight: true });
  const { connection, snapshot } = useRoomConnection({ roomId, userId, slot, isAuthority });
  const roomChannel = useMemo(() => createRoomChannel(connection, slot), [connection, slot]);
  const [room, dispatch, replaceRoom] = useRoomState(roomChannel);
  const custom = useCustomBackgrounds();
  const sceneRef = useRef<HTMLCanvasElement>(null);

  const [phase, setPhase] = useState<Phase>("shoot");
  const [localReady, setLocalReady] = useState(false);
  const [shots, setShots] = useState(empty);
  const [previews, setPreviews] = useState(empty);
  const [notice, setNotice] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState<Slot>(slot);
  const [design, setDesign] = useState<StripDesign>({ ...DEFAULT_STRIP_DESIGN, dateLabel: "" });
  const [consentFor, setConsentFor] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);

  const sessionRef = useRef<SharedSession | null>(null);
  const captures = useRef(new Map<number, ShotCapture>());
  const shotsRef = useRef(shots);
  const stripRequests = useRef(new Map<string, (blob: Blob) => void>());

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  // ------------------------------------------------------------ media wiring

  useEffect(() => {
    connection.setLocalStream(camera.stream);
  }, [connection, camera.stream]);

  const cameraLive = camera.status === "ready" && camera.cameraOn;
  useEffect(() => {
    connection.updatePresence({
      ready: localReady,
      camera: cameraLive,
      mic: camera.micAvailable && camera.micOn,
    });
  }, [connection, localReady, cameraLive, camera.micAvailable, camera.micOn]);

  // The partner's <video> lives inside the stage and remounts between phases.
  const remoteVideoEl = useRef<HTMLVideoElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    remoteStreamRef.current = snapshot.remoteStream;
    const el = remoteVideoEl.current;
    if (el && el.srcObject !== snapshot.remoteStream) {
      el.srcObject = snapshot.remoteStream;
      if (snapshot.remoteStream) void el.play().catch(() => {});
    }
  }, [snapshot.remoteStream]);
  const remoteVideoRef = useCallback((el: HTMLVideoElement | null) => {
    remoteVideoEl.current = el;
    const stream = remoteStreamRef.current;
    if (el && stream && el.srcObject !== stream) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    }
  }, []);
  const getRemoteVideo = useCallback(() => remoteVideoEl.current, []);

  // ------------------------------------------------------------ the scene

  const wantsEffects = room.background.kind !== "original";
  const segmentation = useSegmenter(phase === "shoot" && wantsEffects);
  const effectsAvailable = segmentation.status !== "failed";
  const background = effectsAvailable ? room.background : ORIGINAL;

  // AR effects: each device renders both people's looks on its own canvas
  // (never baked into the WebRTC video), so they survive background removal.
  const myEffect = room.effects[slot];
  const partnerEffect = room.effects[partnerSlot];
  const anyEffect = hasActiveEffect(myEffect) || hasActiveEffect(partnerEffect);
  const faceEffects = useFaceEffects(phase === "shoot" && anyEffect);

  // If effects can't run here, take ours off so your person never sees a
  // look that your own photos wouldn't have.
  const dropOwnEffect = useEffectEvent(() => {
    if (!hasActiveEffect(room.effects[slot])) return;
    dispatch({ type: "set-effect", slot, effect: NO_EFFECT });
  });
  useEffect(() => {
    if (faceEffects.status !== "failed") return;
    const timer = setTimeout(dropOwnEffect, 0);
    return () => clearTimeout(timer);
  }, [faceEffects.status]);

  const createFeeds = useCallback((): Record<Slot, ParticipantFeed> => {
    const local = new VideoFeed(camera.getVideo);
    // Remote video is segmented here too; keep it lighter on phones.
    const remote = new VideoFeed(getRemoteVideo, isCoarse() ? 640 : 960);
    return slot === "left" ? { left: local, right: remote } : { left: remote, right: local };
  }, [camera.getVideo, getRemoteVideo, slot]);

  const peer = snapshot.peer;
  const partnerSource = !peer
    ? {
        force: true,
        placeholder: { title: "your person", subtitle: snapshot.status === "peer-left" ? "disconnected" : "waiting to join" },
      }
    : !peer.camera
      ? { force: true, placeholder: { title: "your person", subtitle: "camera off" } }
      : { force: false, placeholder: { title: "your person", subtitle: "connecting…" } };
  const localSource =
    camera.status === "ready" && !camera.cameraOn
      ? { force: true, placeholder: { title: "you", subtitle: "camera off" } }
      : { force: false, placeholder: null };

  const scene = useBoothScene({
    canvasRef: sceneRef,
    active: phase === "shoot",
    createFeeds,
    inputs: {
      background,
      layouts: room.layouts,
      segmenter: segmentation.segmenter,
      customBackgrounds: custom.images,
      sources: { [slot]: localSource, [partnerSlot]: partnerSource } as Record<Slot, typeof localSource>,
      effects: room.effects,
      effectsRuntime: faceEffects.runtime,
    },
  });

  // ------------------------------------------------------------ sessions

  const resetRound = useCallback(() => {
    sessionRef.current = null;
    captures.current = new Map();
    setShots(empty());
    setPreviews(empty());
    setLocalReady(false);
    setFallbackUsed(false);
  }, []);

  const sequence = useShotSequence({
    onShot: (index) => {
      const session = sessionRef.current;
      if (!session) return false;
      setFlashKey((k) => k + 1);
      if (!muted) playShutter();

      const own = scene.captureLayer(slot);
      const remote = scene.captureLayer(partnerSlot);
      const preview = scene.captureShot();
      setPreviews((prev) => prev.map((p, i) => (i === index ? preview : p)));

      const existing = captures.current.get(index);
      const entry: ShotCapture = {
        own,
        remote,
        partner: existing?.partner ?? null,
        ownCaptured: true,
        done: existing?.done ?? false,
      };
      captures.current.set(index, entry);

      if (isAuthority) {
        if (entry.partner) finalizeShot(session.id, index);
        else setTimeout(() => finalizeShot(session.id, index), LAYER_WAIT_MS);
      } else if (own) {
        // Send our own full-quality layer to the authority for compositing.
        void encodeLayer(own)
          .then((blob) => connection.sendBlob({ kind: "layer", sessionId: session.id, index, cutout: own.cutout, content: own.content }, blob))
          .catch((error) => console.warn("[room] layer upload failed", error));
      }
      return true;
    },
    onTick: (secondsLeft) => {
      if (!muted) playTick(secondsLeft === 1);
    },
    onFinish: () => {
      startTransition(() => setPhase("developing"));
    },
  });

  /** Authority only: compose the canonical photo and send it to the partner. */
  function finalizeShot(sessionId: string, index: number) {
    const session = sessionRef.current;
    if (!session || session.id !== sessionId) return;
    const capture = captures.current.get(index);
    if (!capture || capture.done || !capture.ownCaptured) return;
    capture.done = true;

    const layers: Record<Slot, CapturedLayer | null> = {
      left: null,
      right: null,
      [slot]: capture.own,
      [partnerSlot]: capture.partner ?? capture.remote,
    };
    const bg = resolveBackground(session.background, custom.images);
    const shot = composeShot(
      bg,
      SLOTS.map((s) => ({ slot: s, layer: layers[s], layout: session.layouts[s] })),
    );
    setShots((prev) => prev.map((p, i) => (i === index ? shot : p)));
    void encodeShot(shot)
      .then((blob) => connection.sendBlob({ kind: "shot", sessionId, index }, blob))
      .catch((error) => console.warn("[room] shot delivery failed", error));
  }

  /** Guest fallback if canonical photos never arrive. */
  function composeLocally(session: SharedSession, index: number): HTMLCanvasElement | null {
    const capture = captures.current.get(index);
    if (!capture) return null;
    const layers: Record<Slot, CapturedLayer | null> = {
      left: null,
      right: null,
      [slot]: capture.own,
      [partnerSlot]: capture.remote,
    };
    return composeShot(
      resolveBackground(session.background, custom.images),
      SLOTS.map((s) => ({ slot: s, layer: layers[s], layout: session.layouts[s] })),
    );
  }

  function beginSession(session: SharedSession) {
    resetRound();
    sessionRef.current = session;
    setNotice(null);
    setDesign((d) => ({ ...d, dateLabel: session.dateLabel }));
    sequence.start(connection.toLocalTime(session.startAt));
  }

  function abortSession(reason: string, broadcast: boolean) {
    const session = sessionRef.current;
    sequence.cancel();
    if (broadcast && session) connection.send({ t: "session-abort", sessionId: session.id, reason });
    resetRound();
    setNotice(reason);
    startTransition(() => setPhase("shoot"));
  }

  function retake(broadcast: boolean) {
    if (broadcast) connection.send({ t: "retake" });
    sequence.cancel();
    resetRound();
    startTransition(() => {
      addTransitionType("page-back");
      setPhase("shoot");
    });
  }

  // Authority: start automatically once both people are ready.
  const canStart =
    isAuthority &&
    phase === "shoot" &&
    !sequence.running &&
    localReady &&
    Boolean(peer?.ready) &&
    snapshot.status === "connected" &&
    snapshot.dataOpen &&
    camera.status === "ready";

  const startShared = useEffectEvent(() => {
    if (sessionRef.current) return; // never two sessions at once
    const session: SharedSession = {
      id: crypto.randomUUID(),
      startAt: Date.now() + START_LEAD_MS,
      background,
      layouts: room.layouts,
      dateLabel: formatStripDate(new Date()),
    };
    connection.send({ t: "session-start", session });
    beginSession(session);
  });

  useEffect(() => {
    if (!canStart) return;
    const timer = setTimeout(startShared, 700);
    return () => clearTimeout(timer);
  }, [canStart]);

  // Lost the partner mid-round? Cancel cleanly on both sides.
  const dropRound = useEffectEvent(() =>
    abortSession("The connection dropped, so this round was cancelled. Get ready and try again.", true),
  );
  useEffect(() => {
    if (!sequence.running || snapshot.status === "connected") return;
    const timer = setTimeout(dropRound, 2500);
    return () => clearTimeout(timer);
  }, [sequence.running, snapshot.status]);

  // Developing: wait for all canonical photos, then print.
  const finishDeveloping = useEffectEvent((fallback: boolean) => {
    const session = sessionRef.current;
    if (fallback && session) {
      const filled = shotsRef.current.map((s, i) => s ?? composeLocally(session, i));
      setShots(filled);
      setFallbackUsed(true);
    }
    startTransition(() => {
      addTransitionType("page-forward");
      setPhase("studio");
    });
  });
  const complete = shots.every(Boolean);
  useEffect(() => {
    if (phase !== "developing") return;
    if (complete) {
      const timer = setTimeout(() => finishDeveloping(false), 400);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => finishDeveloping(true), DEVELOP_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, complete]);

  // ------------------------------------------------------------ messages

  async function renderStripFor(requestId: string, requested: StripDesign) {
    const current = shotsRef.current;
    if (!current.every(Boolean)) return;
    const fonts = await loadCanvasFonts();
    const filtered = (current as HTMLCanvasElement[]).map((s, i) => applyFilter(s, getFilter(requested.filterId), i + 1));
    const canvas = document.createElement("canvas");
    renderStrip(canvas, filtered, requested, fonts);
    const blob = await canvasToBlob(canvas, "image/png");
    await connection.sendBlob({ kind: "strip", requestId }, blob).catch(() => {});
  }

  const handleMessage = useEffectEvent((message: PeerMessage) => {
    switch (message.t) {
      case "room-sync":
        if (message.state.rev > room.rev || (message.state.rev === room.rev && !isAuthority)) {
          replaceRoom(normalizeRoomState(message.state));
        }
        break;
      case "session-start":
        if (isAuthority || sessionRef.current || phase !== "shoot") return; // ignore duplicates
        beginSession(message.session);
        break;
      case "session-abort":
        if (sessionRef.current?.id === message.sessionId) abortSession(message.reason, false);
        break;
      case "strip-design":
        setDesign((d) => ({ ...d, ...message.design }));
        break;
      case "strip-sync":
        if (!isAuthority) setDesign(message.design);
        break;
      case "strip-request":
        if (isAuthority) void renderStripFor(message.requestId, message.design);
        break;
      case "retake":
        retake(false);
        break;
    }
  });

  const handleBlob = useEffectEvent(async (meta: BlobMeta, blob: Blob) => {
    try {
      if (meta.kind === "background") {
        await custom.addFromPartner(meta.assetId, blob);
        return;
      }
      if (meta.kind === "strip") {
        stripRequests.current.get(meta.requestId)?.(blob);
        stripRequests.current.delete(meta.requestId);
        return;
      }
      const session = sessionRef.current;
      if (!session || session.id !== meta.sessionId) return;
      if (meta.kind === "layer" && isAuthority) {
        const canvas = await decodeToCanvas(blob);
        const layer: CapturedLayer = { canvas, cutout: meta.cutout === true, content: sanitizeContent(meta.content, canvas) };
        const existing = captures.current.get(meta.index);
        if (existing?.done) return; // arrived too late; fallback already used
        captures.current.set(meta.index, {
          own: existing?.own ?? null,
          remote: existing?.remote ?? null,
          partner: layer,
          ownCaptured: existing?.ownCaptured ?? false,
          done: false,
        });
        finalizeShot(session.id, meta.index);
      } else if (meta.kind === "shot" && !isAuthority) {
        const shot = await decodeToCanvas(blob);
        setShots((prev) => prev.map((p, i) => (i === meta.index ? shot : p)));
      }
    } catch (error) {
      console.warn("[room] could not process incoming file", error);
    }
  });

  useEffect(() => connection.onMessage(handleMessage), [connection]);
  useEffect(() => connection.onBlob((meta, blob) => void handleBlob(meta, blob)), [connection]);

  // When a (new) peer-to-peer link opens, bring each other up to date.
  const syncToPeer = useEffectEvent(async () => {
    if (room.background.kind === "custom") {
      const entry = custom.entries.get(room.background.assetId);
      if (entry?.origin === "me" && entry.shared) {
        const blob = await canvasToBlob(entry.canvas, "image/jpeg", 0.9);
        await connection.sendBlob({ kind: "background", assetId: room.background.assetId }, blob).catch(() => {});
      }
    }
    connection.send({ t: "room-sync", state: room });
    if (isAuthority) connection.send({ t: "strip-sync", design });
  });
  useEffect(() => {
    if (snapshot.dataOpen) void syncToPeer();
  }, [snapshot.dataOpen, peer?.sessionId]);

  // ------------------------------------------------------------ strip


  const fileName = `our-little-booth-${(design.dateLabel || formatStripDate(new Date())).replaceAll(".", "-")}.png`;

  /**
   * Both people download the authority's rendering, byte for byte. If the
   * authority can't be reached, fall back to rendering on this device.
   */
  async function handleDownload(canvas: HTMLCanvasElement): Promise<string | void> {
    if (isAuthority) {
      await downloadCanvasPng(canvas, fileName);
      return;
    }
    if (snapshot.dataOpen) {
      const requestId = crypto.randomUUID();
      const blob = await new Promise<Blob | null>((resolve) => {
        const timer = setTimeout(() => {
          stripRequests.current.delete(requestId);
          resolve(null);
        }, STRIP_REQUEST_TIMEOUT_MS);
        stripRequests.current.set(requestId, (b) => {
          clearTimeout(timer);
          resolve(b);
        });
        connection.send({ t: "strip-request", requestId, design });
      });
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        return;
      }
    }
    await downloadCanvasPng(canvas, fileName);
    return "Your person wasn't reachable, so this copy was rendered on your device (same photos and design).";
  }

  function updateDesign(patch: Partial<StripDesign>) {
    setDesign((d) => ({ ...d, ...patch }));
    const { dateLabel: _ignored, ...rest } = patch;
    void _ignored;
    connection.send({ t: "strip-design", design: rest });
  }

  // ------------------------------------------------------------ backgrounds

  function handleBackgroundChange(selection: BackgroundSelection) {
    if (selection.kind === "custom") {
      const entry = custom.entries.get(selection.assetId);
      if (entry?.origin === "me" && !entry.shared) {
        setConsentFor(selection.assetId); // ask before anything leaves this device
        return;
      }
    }
    dispatch({ type: "set-background", background: selection });
  }

  async function confirmShare() {
    const assetId = consentFor;
    setConsentFor(null);
    const entry = assetId ? custom.entries.get(assetId) : null;
    if (!assetId || !entry) return;
    setSharing(true);
    try {
      const blob = await canvasToBlob(entry.canvas, "image/jpeg", 0.9);
      await connection.sendBlob({ kind: "background", assetId }, blob);
      custom.markShared(assetId);
      dispatch({ type: "set-background", background: { kind: "custom", assetId } });
    } catch {
      setNotice("We couldn't send that image. Check your connection and try again.");
    } finally {
      setSharing(false);
    }
  }

  // ------------------------------------------------------------ render

  const position = sequence.position;
  const activeShot =
    position && (position.kind === "countdown" || position.kind === "review") ? position.shot : null;
  const ready = camera.status === "ready";
  const connected = snapshot.status === "connected" && snapshot.dataOpen;
  const editable = !sequence.running && phase === "shoot";
  const canBeReady = ready && connected && (isAuthority || snapshot.clockReady);
  const names = { [slot]: "You", [partnerSlot]: "Your person" } as Record<Slot, string>;
  const withLook = (s: Slot) => {
    const effect = room.effects[s];
    return effect.items.length > 0 ? `${names[s]} · ${describeItems(effect)}` : names[s];
  };
  const stageStatus: StageStatus =
    ready && anyEffect && faceEffects.status === "loading"
      ? { kind: "loading", text: loadingCopy(hasActiveEffect(myEffect) ? myEffect : partnerEffect) }
      : !wantsEffects || !ready
        ? null
        : segmentation.status === "loading"
          ? "loading"
          : !effectsAvailable
            ? "failed"
            : null;
  const trayShots = shots.map((s, i) => s ?? previews[i]);
  const delivered = shots.filter(Boolean).length;

  const header = (
    <BoothHeader
      step={phase === "shoot" ? 0 : 1}
      muted={muted}
      onToggleMute={() => {
        unlockAudio();
        setMuted((m) => !m);
      }}
      mirror={room.layouts[slot].mirror}
      onToggleMirror={
        editable ? () => dispatch({ type: "set-layout", slot, layout: { mirror: !room.layouts[slot].mirror } }) : undefined
      }
      status={<ConnectionPill status={snapshot.status} />}
      extra={
        <>
          {phase === "shoot" && (
            <EffectsButton
              open={effectsOpen}
              active={hasActiveEffect(myEffect)}
              onClick={() => setEffectsOpen((o) => !o)}
            />
          )}
          <CallControls
            micOn={camera.micOn}
            micAvailable={camera.micAvailable}
            cameraOn={camera.cameraOn}
            cameraReady={ready}
            onToggleMic={() => camera.setMicOn(!camera.micOn)}
            onToggleCamera={() => camera.setCameraOn(!camera.cameraOn)}
          />
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Leave this booth? Your person will see that you left.")) onLeave();
            }}
            aria-label="Leave booth"
            title="Leave booth"
            className="grid size-10 place-items-center rounded-full bg-paper/70 text-ink-soft ring-1 ring-ink/10 transition-colors hover:text-cherry"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </>
      }
    />
  );

  return (
    <div className="flex flex-1 flex-col">
      {header}
      <PartnerAudio stream={snapshot.remoteStream} />

      {phase === "studio" ? (
        <PageTransition key="studio">
          <main className="flex-1">
            <StripStudio
              shots={shots.filter((s): s is HTMLCanvasElement => s !== null)}
              dateLabel={design.dateLabel}
              onRetake={() => retake(true)}
              design={design}
              onDesignChange={updateDesign}
              onDownload={handleDownload}
              footer={
                <p className="mt-4 text-xs text-ink-soft">
                  {fallbackUsed
                    ? "We couldn't receive the shared photos, so these were made on this device."
                    : "You and your person are editing the same strip. Changes appear on both screens."}
                </p>
              }
            />
          </main>
          <PartnerBubble stream={snapshot.remoteStream} cameraOn={Boolean(peer?.camera)} />
        </PageTransition>
      ) : (
        <PageTransition key="shoot">
          <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center px-4 pt-6 pb-12 sm:px-6">
            <div className="animate-rise text-center">
              <p className="font-hand text-2xl text-cherry sm:text-3xl">different places, same moment</p>
              <h1 className="mt-1 font-display text-3xl tracking-tight sm:text-4xl">
                Our <em className="text-cherry">booth</em>
              </h1>
            </div>

            {isAuthority && (snapshot.status === "waiting" || snapshot.status === "peer-left") && (
              <div className="mt-6 w-full">
                <InviteCard roomId={roomId} />
              </div>
            )}

            {snapshot.status === "failed" && (
              <div className="mt-6 flex w-full flex-col items-center gap-3 rounded-3xl bg-paper/80 p-5 text-center shadow-soft">
                <p className="text-sm text-ink-soft">
                  We couldn&apos;t keep a direct connection.{" "}
                  {snapshot.turn
                    ? "One of your networks may be blocking it."
                    : "Some networks need a relay (TURN) server, which isn't configured yet."}
                </p>
                <Button variant="secondary" onClick={() => connection.retry()}>
                  <RefreshCw className="size-4" aria-hidden />
                  Try reconnecting
                </Button>
              </div>
            )}

            <div className="animate-rise relative mt-6 w-full rounded-[28px] bg-paper p-2 shadow-polaroid ring-1 ring-ink/5 [animation-delay:120ms] sm:p-3">
              <BoothStage
                canvasRef={sceneRef}
                videoRef={camera.videoRef}
                remoteVideoRef={remoteVideoRef}
                labels={{ left: withLook("left"), right: withLook("right") }}
                layouts={room.layouts}
                interactive={editable}
                live={slot === "left" ? ready : Boolean(peer?.camera)}
                selectedSlot={selectedSlot}
                onSelectSlot={setSelectedSlot}
                onMove={(s, layout) => dispatch({ type: "set-layout", slot: s, layout })}
                status={stageStatus}
                overlay={
                  <>
                    {!ready && phase === "shoot" && (
                      <CameraPrompt
                        side={slot}
                        status={camera.status}
                        error={camera.error}
                        onStart={() => {
                          unlockAudio();
                          void camera.start();
                        }}
                      />
                    )}
                    <CountdownOverlay position={position} />
                    {phase === "developing" && (
                      <div className="absolute inset-0 z-20 grid place-items-center bg-ink/30 backdrop-blur-[2px]">
                        <p className="animate-pop rounded-full bg-paper/95 px-6 py-2 font-hand text-3xl text-cherry shadow-polaroid">
                          developing… {delivered}/{SHOT_COUNT}
                        </p>
                      </div>
                    )}
                  </>
                }
              />
            </div>

            {effectsOpen && (
              <div className="mt-5 w-full">
                <EffectsPanel
                  value={myEffect}
                  onChange={(effect) => dispatch({ type: "set-effect", slot, effect })}
                  status={faceEffects.status}
                  reason={faceEffects.reason}
                  disabled={!editable}
                  partner={partnerEffect}
                  onClose={() => setEffectsOpen(false)}
                />
              </div>
            )}

            <div className="animate-rise mt-5 grid w-full gap-5 rounded-3xl bg-paper/70 p-5 shadow-soft ring-1 ring-ink/5 [animation-delay:180ms] sm:p-6 md:grid-cols-[1.4fr_1fr] md:gap-8">
              <OptionGroup icon={Images} title="Backdrop · shared">
                <BackgroundPicker
                  value={room.background}
                  onChange={handleBackgroundChange}
                  custom={custom.entries}
                  onUpload={custom.addFromFile}
                  effectsAvailable={effectsAvailable}
                  disabled={!editable || sharing}
                  uploadDisabledReason={connected ? null : "Connect with your person to share your own backdrop."}
                  footnote="Your own images are only sent to your person after you agree."
                />
              </OptionGroup>
              <OptionGroup icon={Move} title="Position · shared">
                <PositionControls
                  names={names}
                  slot={selectedSlot}
                  onSlotChange={setSelectedSlot}
                  layout={room.layouts[selectedSlot]}
                  onChange={(layout) => dispatch({ type: "set-layout", slot: selectedSlot, layout })}
                  onReset={() => dispatch({ type: "reset-layout", slot: selectedSlot })}
                  disabled={!editable}
                />
              </OptionGroup>
            </div>

            <div className="mt-8 flex flex-col items-center gap-3">
              {sequence.running ? (
                <Button
                  variant="secondary"
                  onClick={() => abortSession("You stopped this round.", true)}
                >
                  <X className="size-4" aria-hidden />
                  Stop session
                </Button>
              ) : phase === "shoot" ? (
                <button
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    setNotice(null);
                    setLocalReady((r) => !r);
                  }}
                  disabled={!canBeReady}
                  aria-pressed={localReady}
                  className={`group relative grid size-20 place-items-center rounded-full shadow-polaroid ring-1 ring-ink/10 transition-transform duration-200 hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-50 ${
                    localReady ? "bg-cherry" : "bg-paper"
                  }`}
                  aria-label={localReady ? "Cancel ready" : "I'm ready"}
                >
                  <span
                    className={`grid size-16 place-items-center rounded-full text-paper transition-colors ${
                      localReady ? "bg-paper/15" : "bg-cherry group-hover:bg-cherry-deep"
                    }`}
                  >
                    {localReady ? (
                      <Check className="size-7" aria-hidden />
                    ) : (
                      <Aperture className="size-7 transition-transform duration-500 group-hover:rotate-90" aria-hidden />
                    )}
                  </span>
                </button>
              ) : null}

              <p className="text-center text-sm text-ink-soft" aria-live="polite">
                {sequence.running
                  ? "Look at the camera…"
                  : phase === "developing"
                    ? "Putting your photos together…"
                    : !ready
                      ? "Turn on your camera to begin"
                      : !connected
                        ? "You can take photos together once your person is connected"
                        : !isAuthority && !snapshot.clockReady
                          ? "Syncing your clocks…"
                          : localReady && peer?.ready
                            ? "Both ready, here we go!"
                            : localReady
                              ? "Waiting for your person to be ready…"
                              : peer?.ready
                                ? "Your person is ready! Tap when you are."
                                : "Tap the shutter when you're ready. The countdown starts when you both are."}
              </p>

              {peer && phase === "shoot" && !sequence.running && (
                <div className="flex gap-2 text-xs">
                  <span className={`rounded-full px-2.5 py-1 ${localReady ? "bg-cherry text-paper" : "bg-ink/5 text-ink-soft"}`}>
                    You {localReady ? "✓ ready" : "· not ready"}
                  </span>
                  <span className={`rounded-full px-2.5 py-1 ${peer.ready ? "bg-cherry text-paper" : "bg-ink/5 text-ink-soft"}`}>
                    Your person {peer.ready ? "✓ ready" : "· not ready"}
                  </span>
                </div>
              )}

              {notice && (
                <p className="max-w-sm text-center text-sm text-cherry-deep" role="alert">
                  {notice}
                </p>
              )}
            </div>

            <div className="animate-rise mt-8 w-full [animation-delay:240ms]">
              <ShotTray shots={trayShots} activeShot={activeShot} />
            </div>
          </main>
        </PageTransition>
      )}

      <ConsentDialog
        image={consentFor ? (custom.entries.get(consentFor)?.canvas ?? null) : null}
        onConfirm={() => void confirmShare()}
        onCancel={() => setConsentFor(null)}
      />

      {flashKey > 0 && (
        <div key={flashKey} className="animate-flash pointer-events-none fixed inset-0 z-50 bg-white" aria-hidden />
      )}
    </div>
  );
}

"use client";

import { Aperture, Heart, Images, Move, X } from "lucide-react";
import Link from "next/link";
import { addTransitionType, startTransition, useCallback, useRef, useState } from "react";
import { PageTransition } from "@/components/page-transition";
import { OptionGroup } from "@/components/strip/option-group";
import { StripStudio } from "@/components/strip/strip-studio";
import { Button } from "@/components/ui/button";
import { useBoothScene } from "@/hooks/useBoothScene";
import { useCamera } from "@/hooks/useCamera";
import { useCustomBackgrounds } from "@/hooks/useCustomBackgrounds";
import { useFaceEffects } from "@/hooks/useFaceEffects";
import { useRoomState } from "@/hooks/useRoomState";
import { useSegmenter } from "@/hooks/useSegmenter";
import { useShotSequence } from "@/hooks/useShotSequence";
import { COUNTDOWN_SECONDS, SHOT_COUNT } from "@/lib/booth/config";
import { describeItems, hasActiveEffect, loadingCopy } from "@/lib/effects/catalog";
import { playShutter, playTick, unlockAudio } from "@/lib/booth/sound";
import type { Slot, SlotLayout } from "@/lib/room/room-state";
import type { BackgroundSelection } from "@/lib/scene/backgrounds";
import type { ParticipantFeed } from "@/lib/scene/feeds";
import { PlaceholderFeed } from "@/lib/scene/placeholder-feed";
import { VideoFeed } from "@/lib/scene/video-feed";
import { formatStripDate } from "@/lib/strip/renderStrip";
import { BackgroundPicker } from "./background-picker";
import { BoothHeader } from "./booth-header";
import { BoothStage, type StageStatus } from "./booth-stage";
import { CameraPrompt } from "./camera-prompt";
import { CountdownOverlay } from "./countdown-overlay";
import { EffectsButton, EffectsPanel } from "./effects-panel";
import { PositionControls } from "./position-controls";
import { ShotTray } from "./shot-tray";

type Phase = "shoot" | "studio";

const ORIGINAL: BackgroundSelection = { kind: "original" };
const SOLO_PARTNER = { title: "your person", subtitle: "placeholder · invite them to join" };
const emptyShots = (): (HTMLCanvasElement | null)[] => Array.from({ length: SHOT_COUNT }, () => null);

export function BoothExperience() {
  const camera = useCamera();
  const [room, dispatch] = useRoomState();
  const customBackgrounds = useCustomBackgrounds();
  const sceneRef = useRef<HTMLCanvasElement>(null);

  const [phase, setPhase] = useState<Phase>("shoot");
  const [shots, setShots] = useState(emptyShots);
  const [dateLabel, setDateLabel] = useState("");
  const [flashKey, setFlashKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [mirror, setMirror] = useState(true);
  const [selectedSlot, setSelectedSlot] = useState<Slot>("left");
  const [notice, setNotice] = useState<string | null>(null);
  const [effectsOpen, setEffectsOpen] = useState(false);

  // Only load the model while in the booth with a background that needs it.
  const wantsEffects = room.background.kind !== "original";
  const segmentation = useSegmenter(phase === "shoot" && wantsEffects);
  const effectsAvailable = segmentation.status !== "failed";
  const background = effectsAvailable ? room.background : ORIGINAL;

  // AR effects: engines load only while an effect is worn.
  const myEffect = room.effects.left;
  const faceEffects = useFaceEffects(phase === "shoot" && hasActiveEffect(myEffect));

  // Solo: the partner slot always shows the labelled placeholder.
  const createFeeds = useCallback(
    (): Record<Slot, ParticipantFeed> => ({
      left: new VideoFeed(camera.getVideo),
      right: new PlaceholderFeed(SOLO_PARTNER),
    }),
    [camera.getVideo],
  );

  // Solo mirroring is a local preference layered over the shared layout.
  const layouts: Record<Slot, SlotLayout> = {
    left: { ...room.layouts.left, mirror },
    right: { ...room.layouts.right, mirror: false },
  };

  const boothScene = useBoothScene({
    canvasRef: sceneRef,
    active: phase === "shoot",
    createFeeds,
    inputs: {
      background,
      layouts,
      segmenter: segmentation.segmenter,
      customBackgrounds: customBackgrounds.images,
      sources: {
        left: { placeholder: null, force: false },
        right: { placeholder: SOLO_PARTNER, force: true },
      },
      effects: room.effects,
      effectsRuntime: faceEffects.runtime,
    },
  });

  const sequence = useShotSequence({
    onShot: (index) => {
      const video = camera.getVideo();
      const scene = sceneRef.current;
      if (camera.status !== "ready" || !video || video.videoWidth === 0 || !scene) {
        setNotice("Your camera stopped, so the session was paused. Turn it back on to try again.");
        return false;
      }
      // The photo is the composited scene you see (minus the partner placeholder).
      const shot = boothScene.captureShot();
      if (!shot) return false;
      setShots((prev) => prev.map((s, i) => (i === index ? shot : s)));
      setFlashKey((k) => k + 1);
      if (!muted) playShutter();
    },
    onTick: (secondsLeft) => {
      if (!muted) playTick(secondsLeft === 1);
    },
    onFinish: () => {
      setDateLabel(formatStripDate(new Date()));
      // Release the camera (and, via phase change, the segmenter) right away.
      camera.stop();
      startTransition(() => {
        addTransitionType("page-forward");
        setPhase("studio");
      });
    },
  });

  function handleStart() {
    unlockAudio();
    setNotice(null);
    setShots(emptyShots());
    sequence.start();
  }

  function handleRetake() {
    setShots(emptyShots());
    startTransition(() => {
      addTransitionType("page-back");
      setPhase("shoot");
    });
    // Permission was already granted, so this reconnects almost instantly.
    void camera.start();
  }

  const position = sequence.position;
  const activeShot =
    position && (position.kind === "countdown" || position.kind === "review") ? position.shot : null;
  const ready = camera.status === "ready";
  const editable = !sequence.running;
  const stageStatus: StageStatus =
    ready && hasActiveEffect(myEffect) && faceEffects.status === "loading"
      ? { kind: "loading", text: loadingCopy(myEffect) }
      : !wantsEffects || !ready
        ? null
        : segmentation.status === "loading"
          ? "loading"
          : !effectsAvailable
            ? "failed"
            : null;

  return (
    <div className="flex flex-1 flex-col">
      <BoothHeader
        step={phase === "shoot" ? 0 : 1}
        muted={muted}
        onToggleMute={() => {
          unlockAudio();
          setMuted((m) => !m);
        }}
        mirror={mirror}
        onToggleMirror={phase === "shoot" && editable ? () => setMirror((m) => !m) : undefined}
        extra={
          <>
          {phase === "shoot" && (
          <EffectsButton
            open={effectsOpen}
            active={hasActiveEffect(myEffect)}
            onClick={() => setEffectsOpen((o) => !o)}
          />
          )}
          <Link
            href="/room"
            className="hidden h-10 items-center gap-1.5 rounded-full bg-paper/70 px-4 text-sm font-medium text-cherry-deep ring-1 ring-ink/10 transition-colors hover:ring-cherry/30 sm:inline-flex"
          >
            <Heart className="size-4" aria-hidden />
            Invite your person
          </Link>
          </>
        }
      />

      {phase === "shoot" ? (
        <PageTransition key="shoot">
          <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center px-4 pt-6 pb-12 sm:px-6">
            <div className="animate-rise text-center">
              <p className="font-hand text-2xl text-cherry sm:text-3xl">smile, my love</p>
              <h1 className="mt-1 font-display text-3xl tracking-tight sm:text-4xl">
                Strike <em className="text-cherry">four</em> poses
              </h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
                A {COUNTDOWN_SECONDS}-second countdown before each of {SHOT_COUNT} shots. Pick a backdrop and lean in
                close.
              </p>
            </div>

            {/* One booth, one backdrop, both of you. */}
            <div className="animate-rise relative mt-7 w-full rounded-[28px] bg-paper p-2 shadow-polaroid ring-1 ring-ink/5 [animation-delay:120ms] sm:p-3">
              <BoothStage
                canvasRef={sceneRef}
                videoRef={camera.videoRef}
                labels={{
                  left: myEffect.items.length > 0 ? `You · ${describeItems(myEffect)}` : "You",
                  right: "Placeholder · invite your person",
                }}
                layouts={room.layouts}
                interactive={editable}
                live={ready}
                selectedSlot={selectedSlot}
                onSelectSlot={setSelectedSlot}
                onMove={(slot, layout) => dispatch({ type: "set-layout", slot, layout })}
                status={stageStatus}
                overlay={
                  <>
                    {!ready && (
                      <CameraPrompt status={camera.status} error={camera.error} onStart={() => void camera.start()} />
                    )}
                    <CountdownOverlay position={position} />
                  </>
                }
              />
            </div>

            {effectsOpen && (
              <div className="mt-5 w-full">
                <EffectsPanel
                  value={myEffect}
                  onChange={(effect) => dispatch({ type: "set-effect", slot: "left", effect })}
                  status={faceEffects.status}
                  reason={faceEffects.reason}
                  disabled={!editable}
                  onClose={() => setEffectsOpen(false)}
                />
              </div>
            )}

            <div className="animate-rise mt-5 grid w-full gap-5 rounded-3xl bg-paper/70 p-5 shadow-soft ring-1 ring-ink/5 [animation-delay:180ms] sm:p-6 md:grid-cols-[1.4fr_1fr] md:gap-8">
              <OptionGroup icon={Images} title="Backdrop">
                <BackgroundPicker
                  value={room.background}
                  onChange={(bg) => dispatch({ type: "set-background", background: bg })}
                  custom={customBackgrounds.entries}
                  onUpload={customBackgrounds.addFromFile}
                  effectsAvailable={effectsAvailable}
                  disabled={!editable}
                />
              </OptionGroup>
              <OptionGroup icon={Move} title="Position">
                <PositionControls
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
                <Button variant="secondary" onClick={sequence.cancel}>
                  <X className="size-4" aria-hidden />
                  Stop session
                </Button>
              ) : (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={!ready}
                  className="group relative grid size-20 place-items-center rounded-full bg-paper shadow-polaroid ring-1 ring-ink/10 transition-transform duration-200 hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
                  aria-label="Start the photo session"
                >
                  <span className="grid size-16 place-items-center rounded-full bg-cherry text-paper transition-colors group-hover:bg-cherry-deep">
                    <Aperture className="size-7 transition-transform duration-500 group-hover:rotate-90" aria-hidden />
                  </span>
                </button>
              )}
              <p className="text-sm text-ink-soft" aria-live="polite">
                {sequence.running
                  ? "Look at the camera…"
                  : ready
                    ? "Press the shutter when you're both ready"
                    : "Turn on your camera to begin"}
              </p>
              {notice && (
                <p className="max-w-sm text-center text-sm text-cherry-deep" role="alert">
                  {notice}
                </p>
              )}
            </div>

            <div className="animate-rise mt-8 w-full [animation-delay:240ms]">
              <ShotTray shots={shots} activeShot={activeShot} />
            </div>
          </main>
        </PageTransition>
      ) : (
        <PageTransition key="studio">
          <main className="flex-1">
            <StripStudio
              shots={shots.filter((s): s is HTMLCanvasElement => s !== null)}
              dateLabel={dateLabel}
              onRetake={handleRetake}
            />
          </main>
        </PageTransition>
      )}

      {/* Camera flash, replayed on every capture. */}
      {flashKey > 0 && (
        <div
          key={flashKey}
          className="animate-flash pointer-events-none fixed inset-0 z-50 bg-white"
          aria-hidden
        />
      )}
    </div>
  );
}

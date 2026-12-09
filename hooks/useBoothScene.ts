"use client";

import { type RefObject, useCallback, useEffect, useEffectEvent, useRef } from "react";
import { createCanvas, get2d } from "@/lib/canvas";
import type { EffectSelection } from "@/lib/effects/catalog";
import { effectsDiagnostics } from "@/lib/effects/diagnostics";
import type { EffectsRuntime } from "@/lib/effects/runtime";
import type { Slot, SlotLayout } from "@/lib/room/room-state";
import { type BackgroundSelection, backgroundKey } from "@/lib/scene/backgrounds";
import {
  type CapturedLayer,
  captureParticipant,
  composeScene,
  resolveBackground,
  SCENE_HEIGHT,
  SCENE_WIDTH,
} from "@/lib/scene/compositor";
import type { ParticipantFeed, ParticipantLayer } from "@/lib/scene/feeds";
import { PlaceholderFeed, type PlaceholderText } from "@/lib/scene/placeholder-feed";
import { initialQualityLevel, QualityGovernor } from "@/lib/scene/quality";
import type { PersonSegmenter } from "@/lib/segmentation/person-segmenter";

const FADE_MS = 380;
const SLOTS: Slot[] = ["left", "right"];

/**
 * What to show in a slot. With `force`, always show the placeholder (e.g.
 * camera off). Otherwise show the live feed, falling back to the placeholder
 * (if given) while the feed has no frames yet.
 */
export interface SlotSource {
  placeholder: PlaceholderText | null;
  force: boolean;
}

export interface SceneInputs {
  background: BackgroundSelection;
  layouts: Record<Slot, SlotLayout>;
  segmenter: PersonSegmenter | null;
  customBackgrounds: ReadonlyMap<string, HTMLCanvasElement>;
  sources: Record<Slot, SlotSource>;
  /** Each participant's AR effect (applied to their live video only). */
  effects?: Record<Slot, EffectSelection>;
  /** Loaded effect engines, or null while loading / unavailable. */
  effectsRuntime?: EffectsRuntime | null;
}

const DEFAULT_TEXT: PlaceholderText = { title: "your person", subtitle: "placeholder" };

/**
 * Drives the live booth canvas with requestAnimationFrame while `active`.
 * Inputs are read fresh every frame (no loop restarts on state changes), and
 * the loop is independent of the countdown timer, so a slow frame can never
 * delay a shot. Feeds are created on start and disposed on stop.
 */
export function useBoothScene({
  canvasRef,
  active,
  createFeeds,
  inputs,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  active: boolean;
  /** Must be stable (e.g. useCallback). */
  createFeeds: () => Record<Slot, ParticipantFeed>;
  inputs: SceneInputs;
}) {
  const readInputs = useEffectEvent(() => inputs);
  /** The layers drawn in the most recent frame, for capture. */
  const lastFrame = useRef<{
    layers: Record<Slot, ParticipantLayer | null>;
    background: HTMLCanvasElement | null;
    layouts: Record<Slot, SlotLayout>;
  } | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = SCENE_WIDTH;
    canvas.height = SCENE_HEIGHT;
    const ctx = get2d(canvas);
    const feeds = createFeeds();
    const placeholders: Record<Slot, PlaceholderFeed> = {
      left: new PlaceholderFeed(DEFAULT_TEXT),
      right: new PlaceholderFeed(DEFAULT_TEXT),
    };

    const fade = createCanvas(SCENE_WIDTH, SCENE_HEIGHT);
    let fadeStart = Number.NEGATIVE_INFINITY;
    let lastKey: string | null = null;
    let raf = 0;
    let stopped = false;

    // Placeholder labels use web fonts; redraw once they're available.
    void document.fonts?.ready.then(() => {
      if (!stopped) SLOTS.forEach((slot) => placeholders[slot].repaint());
    });

    const governor = new QualityGovernor(initialQualityLevel());

    const render = (now: number) => {
      const started = performance.now();
      const quality = governor.level;
      const { background, layouts, segmenter, customBackgrounds, sources, effects, effectsRuntime = null } = readInputs();
      const bg = resolveBackground(background, customBackgrounds);
      const layers = {} as Record<Slot, ParticipantLayer | null>;

      for (const slot of SLOTS) {
        const source = sources[slot];
        let layer: ParticipantLayer | null = null;
        if (!source.force) {
          // Only pay for segmentation when there's a background to put people on.
          feeds[slot].update({
            segmenter: bg ? segmenter : null,
            mirror: layouts[slot].mirror,
            effect: effects?.[slot] ?? null,
            effects: effectsRuntime,
            quality,
          });
          layer = feeds[slot].layer();
        }
        if (!layer && source.placeholder) {
          placeholders[slot].setText(source.placeholder);
          placeholders[slot].update();
          layer = placeholders[slot].layer();
        }
        layers[slot] = layer;
      }
      lastFrame.current = { layers, background: bg, layouts };

      const key = backgroundKey(background);
      if (lastKey !== null && key !== lastKey) {
        // Crossfade from the last frame into the new background.
        get2d(fade).drawImage(canvas, 0, 0);
        fadeStart = now;
      }
      lastKey = key;

      composeScene(
        ctx,
        bg,
        SLOTS.map((slot) => ({ slot, layer: layers[slot], layout: layouts[slot] })),
      );

      const t = (now - fadeStart) / FADE_MS;
      if (t < 1) {
        ctx.globalAlpha = 1 - t * t;
        ctx.drawImage(fade, 0, 0);
        ctx.globalAlpha = 1;
      }

      governor.sample(performance.now() - started, now);
      if (process.env.NODE_ENV !== "production") effectsDiagnostics.scene = governor.stats;
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      lastFrame.current = null;
      SLOTS.forEach((slot) => {
        feeds[slot].dispose();
        placeholders[slot].dispose();
      });
      fade.width = fade.height = 0;
    };
  }, [active, canvasRef, createFeeds]);

  /**
   * Freeze one participant's current layer at full quality (cut-out when a
   * background is in use, otherwise the opaque frame). Returns an independent
   * copy, safe to keep or send; null for an empty slot or a placeholder.
   */
  const captureLayer = useCallback((slot: Slot): CapturedLayer | null => {
    const frame = lastFrame.current;
    return frame ? captureParticipant(frame.layers[slot], frame.background !== null) : null;
  }, []);

  /**
   * The photo as seen live, minus placeholders: an absent partner leaves
   * their side of the background empty instead of an "invite" graphic.
   */
  const captureShot = useCallback((): HTMLCanvasElement | null => {
    const frame = lastFrame.current;
    if (!frame) return null;
    const shot = createCanvas(SCENE_WIDTH, SCENE_HEIGHT);
    composeScene(
      get2d(shot),
      frame.background,
      SLOTS.map((slot) => {
        const layer = frame.layers[slot];
        return { slot, layout: frame.layouts[slot], layer: layer?.placeholder ? null : layer };
      }),
    );
    return shot;
  }, []);

  return { captureLayer, captureShot };
}

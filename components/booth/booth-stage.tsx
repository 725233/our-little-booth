"use client";

import { LoaderCircle, Move, TriangleAlert } from "lucide-react";
import { type ReactNode, type Ref, type RefObject, useRef } from "react";
import type { Slot, SlotLayout } from "@/lib/room/room-state";
import { SCENE_HEIGHT, SCENE_WIDTH } from "@/lib/scene/compositor";
import { PanelLabel } from "./panel-label";

export type StageStatus = "loading" | "failed" | { kind: "loading" | "failed"; text: string } | null;

interface Drag {
  pointerId: number;
  slot: Slot;
  startX: number;
  startY: number;
  origin: SlotLayout;
}

/**
 * The unified booth: one canvas showing both participants on a shared
 * background. Drag a person to move them. The hidden <video> is the local
 * camera source the scene renderer reads from.
 */
export function BoothStage({
  canvasRef,
  videoRef,
  remoteVideoRef,
  labels,
  layouts,
  interactive,
  live,
  selectedSlot,
  onSelectSlot,
  onMove,
  status,
  overlay,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  videoRef: Ref<HTMLVideoElement>;
  /** The partner's WebRTC video (room mode). */
  remoteVideoRef?: Ref<HTMLVideoElement>;
  /** Chips shown in the top corners. `live` decorates the left one. */
  labels: Record<Slot, ReactNode>;
  layouts: Record<Slot, SlotLayout>;
  interactive: boolean;
  live: boolean;
  selectedSlot: Slot;
  onSelectSlot: (slot: Slot) => void;
  onMove: (slot: Slot, layout: Partial<SlotLayout>) => void;
  /** A short status pill; strings use the default background-removal copy. */
  status: StageStatus;
  overlay?: ReactNode;
}) {
  const pill =
    typeof status === "string"
      ? { kind: status, text: status === "loading" ? "Preparing background magic…" : "Showing original camera" }
      : status;
  const drag = useRef<Drag | null>(null);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!interactive || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const slot: Slot = e.clientX - rect.left < rect.width / 2 ? "left" : "right";
    onSelectSlot(slot);
    drag.current = { pointerId: e.pointerId, slot, startX: e.clientX, startY: e.clientY, origin: layouts[slot] };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onMove(d.slot, {
      x: d.origin.x + (e.clientX - d.startX) / rect.width,
      y: d.origin.y + (e.clientY - d.startY) / rect.height,
    });
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  }

  return (
    <div
      className={`relative aspect-[3/2] w-full touch-none overflow-hidden rounded-[22px] bg-film select-none ${
        interactive ? "cursor-grab active:cursor-grabbing" : ""
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* Camera source for the renderer; never shown directly. */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      {remoteVideoRef && (
        <video
          ref={remoteVideoRef}
          autoPlay
          muted
          playsInline
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}
      <canvas
        ref={canvasRef}
        width={SCENE_WIDTH}
        height={SCENE_HEIGHT}
        role="img"
        aria-label="Live photobooth preview with both of you on the shared background"
        className="absolute inset-0 h-full w-full"
      />

      <PanelLabel live={live}>{labels.left}</PanelLabel>
      <span className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 rounded-full bg-paper/85 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-ink ring-1 ring-ink/10 backdrop-blur-md sm:top-3 sm:right-3">
        {labels.right}
      </span>

      {interactive && live && (
        <span
          className={`pointer-events-none absolute bottom-3 z-10 hidden items-center gap-1 rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-medium text-paper backdrop-blur sm:inline-flex ${
            selectedSlot === "left" ? "left-3" : "right-3"
          }`}
        >
          <Move className="size-3" aria-hidden />
          drag to move
        </span>
      )}

      {pill && (
        <span
          className="absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-paper/90 px-3 py-1.5 text-[11px] font-medium text-ink-soft shadow-soft"
          role="status"
        >
          {pill.kind === "loading" ? (
            <LoaderCircle className="size-3.5 animate-spin text-cherry" aria-hidden />
          ) : (
            <TriangleAlert className="size-3.5 text-cherry" aria-hidden />
          )}
          {pill.text}
        </span>
      )}

      {overlay}
    </div>
  );
}

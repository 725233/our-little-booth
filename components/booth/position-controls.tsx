"use client";

import { RotateCcw } from "lucide-react";
import { LAYOUT_LIMITS, type Slot, type SlotLayout } from "@/lib/room/room-state";

function Slider({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid grid-cols-[4.5rem_1fr] items-center gap-3 text-xs font-medium text-ink-soft">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-cherry disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-8"
      />
    </label>
  );
}

const DEFAULT_NAMES: Record<Slot, string> = { left: "You", right: "Your person" };

export function PositionControls({
  names = DEFAULT_NAMES,
  slot,
  onSlotChange,
  layout,
  onChange,
  onReset,
  disabled,
}: {
  names?: Record<Slot, string>;
  slot: Slot;
  onSlotChange: (slot: Slot) => void;
  layout: SlotLayout;
  onChange: (layout: Partial<SlotLayout>) => void;
  onReset: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-cream-deep/70 p-1" role="group" aria-label="Who to adjust">
          {(["left", "right"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={slot === s}
              onClick={() => onSlotChange(s)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors pointer-coarse:py-2.5 ${
                slot === s ? "bg-paper text-ink shadow-soft" : "text-ink-soft hover:text-ink"
              }`}
            >
              {names[s]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={disabled}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-ink-soft transition-colors hover:text-cherry disabled:opacity-40 pointer-coarse:px-3 pointer-coarse:py-2.5"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          Reset
        </button>
      </div>

      <Slider
        label="Left · right"
        value={layout.x}
        min={LAYOUT_LIMITS.x.min}
        max={LAYOUT_LIMITS.x.max}
        disabled={disabled}
        onChange={(x) => onChange({ x })}
      />
      {/* Inverted so dragging the slider right moves the person up. */}
      <Slider
        label="Height"
        value={-layout.y}
        min={-LAYOUT_LIMITS.y.max}
        max={-LAYOUT_LIMITS.y.min}
        disabled={disabled}
        onChange={(v) => onChange({ y: -v })}
      />
      <Slider
        label="Size"
        value={layout.scale}
        min={LAYOUT_LIMITS.scale.min}
        max={LAYOUT_LIMITS.scale.max}
        disabled={disabled}
        onChange={(scale) => onChange({ scale })}
      />
      <p className="text-[11px] text-ink-soft/80">Tip: you can also drag either person on the preview.</p>
    </div>
  );
}

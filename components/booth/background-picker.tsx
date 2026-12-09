"use client";

import { Check, ImagePlus, Video } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CustomBackground } from "@/hooks/useCustomBackgrounds";
import { CanvasImage } from "./canvas-image";
import {
  BACKGROUND_PRESETS,
  type BackgroundPresetId,
  type BackgroundSelection,
  paintPresetInto,
} from "@/lib/scene/backgrounds";

function PresetThumb({ id }: { id: BackgroundPresetId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) paintPresetInto(ref.current, id);
  }, [id]);
  return <canvas ref={ref} width={144} height={96} aria-hidden className="h-full w-full" />;
}

function Tile({
  label,
  selected,
  disabled,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      title={label}
      className="group flex w-[4.5rem] shrink-0 snap-start flex-col items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-40 sm:w-20"
    >
      <span
        className={`relative block aspect-[3/2] w-full overflow-hidden rounded-xl transition-all duration-200 group-enabled:group-hover:-translate-y-0.5 group-active:scale-95 ${
          selected ? "ring-2 ring-cherry ring-offset-2 ring-offset-cream" : "ring-1 ring-ink/15"
        }`}
      >
        {children}
        {selected && (
          <span className="animate-pop absolute right-1 bottom-1 grid size-4 place-items-center rounded-full bg-cherry text-paper">
            <Check className="size-3" strokeWidth={3} aria-hidden />
          </span>
        )}
      </span>
      <span
        className={`line-clamp-1 text-[11px] font-medium ${selected ? "text-cherry-deep" : "text-ink-soft"}`}
      >
        {label}
      </span>
    </button>
  );
}

export function BackgroundPicker({
  value,
  onChange,
  custom,
  onUpload,
  effectsAvailable,
  disabled,
  uploadDisabledReason = null,
  footnote = "Uploaded images stay on this device.",
}: {
  value: BackgroundSelection;
  onChange: (selection: BackgroundSelection) => void;
  custom: ReadonlyMap<string, CustomBackground>;
  onUpload: (file: File) => Promise<string>;
  /** False if background removal failed to load on this device. */
  effectsAvailable: boolean;
  disabled: boolean;
  /** Why uploading is unavailable right now (shown as a hint), if it is. */
  uploadDisabledReason?: string | null;
  footnote?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const customList = [...custom.entries()];
  const mine = customList.some(([, e]) => e.origin === "me");
  const lockEffects = disabled || !effectsAvailable;

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const assetId = await onUpload(file);
      onChange({ kind: "custom", assetId });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "We couldn't read that image.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-3" role="group" aria-label="Background">
        <Tile
          label="Original"
          selected={value.kind === "original"}
          disabled={disabled}
          onClick={() => onChange({ kind: "original" })}
        >
          <span className="grid h-full w-full place-items-center bg-film text-paper/80">
            <Video className="size-5" aria-hidden />
          </span>
        </Tile>

        {BACKGROUND_PRESETS.map((preset) => (
          <Tile
            key={preset.id}
            label={preset.name}
            selected={effectsAvailable && value.kind === "preset" && value.id === preset.id}
            disabled={lockEffects}
            onClick={() => onChange({ kind: "preset", id: preset.id })}
          >
            <PresetThumb id={preset.id} />
          </Tile>
        ))}

        {customList.map(([assetId, entry]) => (
          <Tile
            key={assetId}
            label={entry.origin === "me" ? "Your photo" : "Their photo"}
            selected={effectsAvailable && value.kind === "custom" && value.assetId === assetId}
            disabled={lockEffects}
            onClick={() => onChange({ kind: "custom", assetId })}
          >
            <CanvasImage source={entry.canvas} width={144} label="" className="h-full w-full object-cover" />
          </Tile>
        ))}

        <Tile
          label={uploading ? "Loading…" : mine ? "Replace" : "Upload"}
          selected={false}
          disabled={lockEffects || uploading || Boolean(uploadDisabledReason)}
          onClick={() => fileRef.current?.click()}
        >
          <span className="grid h-full w-full place-items-center border-2 border-dashed border-ink/20 bg-paper text-ink-soft">
            <ImagePlus className="size-5" aria-hidden />
          </span>
        </Tile>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      </div>

      {!effectsAvailable && (
        <p className="mt-1 text-xs text-cherry-deep" role="status">
          Background removal couldn&apos;t start on this device, so the booth is using your original camera.
        </p>
      )}
      {uploadError && (
        <p className="mt-1 text-xs text-cherry-deep" role="alert">
          {uploadError}
        </p>
      )}
      <p className="mt-1 text-[11px] text-ink-soft/80">{uploadDisabledReason ?? footnote}</p>
    </div>
  );
}

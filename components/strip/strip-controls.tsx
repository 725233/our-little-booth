"use client";

import {
  Ban,
  CalendarHeart,
  Cherry,
  Flower2,
  Heart,
  type LucideIcon,
  Palette,
  Ribbon,
  Sparkles,
  Sticker,
  Type,
  WandSparkles,
} from "lucide-react";
import type { CSSProperties } from "react";
import { PHOTO_FILTERS } from "@/lib/strip/filters";
import type { StripDesign } from "@/lib/strip/renderStrip";
import { STICKER_PACKS } from "@/lib/strip/stickers";
import { FRAME_THEMES, type FrameTheme } from "@/lib/strip/themes";
import { Chip, OptionGroup } from "./option-group";

export const CAPTION_MAX = 32;

const stickerIcons: Record<string, LucideIcon> = {
  none: Ban,
  hearts: Heart,
  sparkles: Sparkles,
  cherries: Cherry,
  bows: Ribbon,
  flowers: Flower2,
};

function swatchStyle(theme: FrameTheme): CSSProperties {
  const c = theme.patternColor ?? "transparent";
  switch (theme.pattern) {
    case "dots":
      return {
        backgroundColor: theme.background,
        backgroundImage: `radial-gradient(circle, ${c} 0 2px, transparent 2.5px)`,
        backgroundSize: "9px 9px",
      };
    case "gingham":
      return {
        backgroundColor: theme.background,
        backgroundImage: `linear-gradient(90deg, ${c} 50%, transparent 50%), linear-gradient(${c} 50%, transparent 50%)`,
        backgroundSize: "10px 10px",
      };
    case "sprockets":
      return {
        backgroundColor: theme.background,
        backgroundImage: `radial-gradient(circle, ${c} 0 1.5px, transparent 2px)`,
        backgroundSize: "100% 8px",
        backgroundPosition: "-12px 0",
      };
    default:
      return { backgroundColor: theme.background };
  }
}

export function StripControls({
  design,
  onChange,
  filterPreviewUrl,
}: {
  design: StripDesign;
  onChange: (patch: Partial<StripDesign>) => void;
  /** Small JPEG of the first shot, used to preview filters. */
  filterPreviewUrl: string | null;
}) {
  return (
    <div className="flex flex-col gap-8">
      <OptionGroup icon={Palette} title="Frame">
        <div className="flex flex-wrap gap-3">
          {FRAME_THEMES.map((theme) => {
            const selected = design.themeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={selected}
                aria-label={theme.name}
                title={theme.name}
                onClick={() => onChange({ themeId: theme.id })}
                className={`size-11 rounded-full ring-1 ring-ink/15 transition-transform duration-200 hover:scale-110 active:scale-95 ${
                  selected ? "scale-110 outline-2 outline-offset-[3px] outline-cherry outline-solid" : ""
                }`}
                style={swatchStyle(theme)}
              />
            );
          })}
        </div>
      </OptionGroup>

      <OptionGroup icon={WandSparkles} title="Filter">
        <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-2">
          {PHOTO_FILTERS.map((filter) => {
            const selected = design.filterId === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange({ filterId: filter.id })}
                className="group flex shrink-0 snap-start flex-col items-center gap-1.5"
              >
                <span
                  className={`block h-14 w-20 overflow-hidden rounded-lg bg-cream-deep transition-all duration-200 group-active:scale-95 ${
                    selected ? "ring-2 ring-cherry ring-offset-2 ring-offset-cream" : "ring-1 ring-ink/10"
                  }`}
                >
                  {filterPreviewUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- in-memory data URL preview
                    <img
                      src={filterPreviewUrl}
                      alt=""
                      className="h-full w-full object-cover"
                      style={{ filter: filter.css }}
                    />
                  )}
                </span>
                <span className={`text-xs font-medium ${selected ? "text-cherry-deep" : "text-ink-soft"}`}>
                  {filter.name}
                </span>
              </button>
            );
          })}
        </div>
      </OptionGroup>

      <OptionGroup icon={Sticker} title="Stickers">
        <div className="flex flex-wrap gap-2">
          {STICKER_PACKS.map((pack) => {
            const Icon = stickerIcons[pack.id] ?? Sparkles;
            return (
              <Chip
                key={pack.id}
                selected={design.stickerPackId === pack.id}
                onClick={() => onChange({ stickerPackId: pack.id })}
              >
                <Icon className="size-4" aria-hidden />
                {pack.name}
              </Chip>
            );
          })}
        </div>
      </OptionGroup>

      <OptionGroup icon={Type} title="Caption">
        <div className="relative">
          <input
            type="text"
            value={design.caption}
            maxLength={CAPTION_MAX}
            onChange={(e) => onChange({ caption: e.target.value })}
            placeholder="write something sweet…"
            aria-label="Caption"
            className="h-12 w-full rounded-2xl bg-paper px-4 pr-14 font-hand text-2xl text-ink ring-1 ring-ink/10 transition-shadow outline-none placeholder:text-ink-soft/50 focus:ring-2 focus:ring-cherry/60"
          />
          <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[11px] text-ink-soft tabular-nums">
            {design.caption.length}/{CAPTION_MAX}
          </span>
        </div>
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2.5 text-sm text-ink-soft select-none">
          <input
            type="checkbox"
            checked={design.showDate}
            onChange={(e) => onChange({ showDate: e.target.checked })}
            className="size-4 accent-cherry"
          />
          <CalendarHeart className="size-4 text-cherry" aria-hidden />
          Print today&apos;s date
          <span className="text-ink-soft/70">({design.dateLabel})</span>
        </label>
      </OptionGroup>
    </div>
  );
}

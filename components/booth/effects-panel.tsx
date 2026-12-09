"use client";

import { Check, LoaderCircle, Sparkles, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  availableCategories,
  BEAUTY,
  COLORS,
  describeEffect,
  EFFECTS,
  type EffectCategoryId,
  type EffectSelection,
  hasActiveEffect,
  loadingCopy,
  NO_EFFECT,
  setBeauty,
  setFit,
  setColor,
  setColorAmount,
  toggleItem,
} from "@/lib/effects/catalog";
import { type EffectsFailure, type EffectsStatus, retryEffects } from "@/lib/effects/effects-store";
import { BeautyThumbnail, ColorThumbnail, EffectThumbnail } from "./effect-thumbnail";

/** Start downloading the engines as soon as the panel opens (strong intent). */
function prefetchEngines() {
  void import("@/lib/effects/face-tracker").then((m) => m.preloadFaceTracking()).catch(() => {});
  void import("@/lib/effects/character-renderer").catch(() => {});
}

const FAILURE_COPY: Record<EffectsFailure, string> = {
  unsupported: "Effects need 3D graphics (WebGL), which this browser or device doesn't offer.",
  load: "Effects couldn't load. Check your connection and pick one again to retry.",
  lost: "Your device's graphics paused effects. Pick one again to turn them back on.",
};

const CATEGORY_HINT: Partial<Record<EffectCategoryId, string>> = {
  fruit: "One fruit at a time. Add glasses, blush, hearts or sparkles on top.",
  animal: "Mix with glasses, a moustache, blush, hearts or sparkles.",
  romantic: "Hearts, sparkles, blush and ribbons all combine.",
  accessory: "One pair of glasses at a time; combine with anything else.",
};

function Tile({
  label,
  selected,
  disabled,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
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
        className={`relative block aspect-square w-full overflow-hidden rounded-2xl transition-all duration-200 group-enabled:group-hover:-translate-y-0.5 group-active:scale-95 ${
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
      <span className={`line-clamp-1 text-[11px] font-medium ${selected ? "text-cherry-deep" : "text-ink-soft"}`}>{label}</span>
    </button>
  );
}

function Slider({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const percent = Math.round(value * 100);
  return (
    <label className="flex min-w-0 flex-1 items-center gap-3 text-xs text-ink-soft">
      <span className="w-20 shrink-0 font-medium text-ink">{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={percent}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="h-1.5 min-w-0 flex-1 cursor-pointer accent-cherry disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-8"
        aria-valuetext={`${percent}%`}
      />
      <span className="w-9 shrink-0 text-right tabular-nums">{percent}%</span>
    </label>
  );
}

/**
 * Meet-style effects picker for *your own* look. Each person picks their own;
 * the partner's choice is shown read-only. Selection is live: the booth
 * preview above is the preview. Items combine (one per spot on the face),
 * plus an optional colour look and beauty settings.
 */
export function EffectsPanel({
  value,
  onChange,
  status,
  reason,
  disabled,
  partner,
  onClose,
}: {
  value: EffectSelection;
  onChange: (selection: EffectSelection) => void;
  status: EffectsStatus;
  reason: EffectsFailure | null;
  disabled: boolean;
  /** Room mode: what the other person is wearing. */
  partner?: EffectSelection | null;
  onClose: () => void;
}) {
  const categories = availableCategories();
  const [category, setCategory] = useState<EffectCategoryId>(categories[0]?.id ?? "fruit");
  const active = hasActiveEffect(value);

  useEffect(prefetchEngines, []);

  const change = (next: EffectSelection) => {
    if (status === "failed") retryEffects();
    onChange(next);
  };

  let statusLine: React.ReactNode = null;
  if (active && status === "loading") {
    statusLine = (
      <>
        <LoaderCircle className="size-3.5 animate-spin text-cherry" aria-hidden />
        {loadingCopy(value)}
      </>
    );
  } else if (status === "failed" && reason) {
    statusLine = (
      <>
        <TriangleAlert className="size-3.5 text-cherry" aria-hidden />
        {FAILURE_COPY[reason]}
      </>
    );
  } else if (active) {
    statusLine = `${describeEffect(value)}. ${partner !== undefined ? "Your person sees it too, and it'll be in your photos." : "It'll be in your photos."}`;
  }

  let body: React.ReactNode;
  if (category === "beauty") {
    body = (
      <div className="mt-3 flex flex-col gap-3">
        {BEAUTY.map((b) => (
          <div key={b.id} className="flex items-center gap-3">
            <span className="block size-11 shrink-0 overflow-hidden rounded-xl ring-1 ring-ink/10" title={b.hint}>
              <BeautyThumbnail id={b.id} />
            </span>
            <Slider label={b.name} value={value.beauty[b.id]} disabled={disabled} onChange={(v) => change(setBeauty(value, b.id, v))} />
          </div>
        ))}
      </div>
    );
  } else if (category === "color") {
    body = (
      <>
        <div className="-mx-1 mt-3 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-2" role="group" aria-label="Colour looks">
          <Tile label="None" selected={!value.color} disabled={disabled} onClick={() => change(setColor(value, null))}>
            <ColorThumbnail color={null} />
          </Tile>
          {COLORS.map((c) => (
            <Tile key={c.id} label={c.name} selected={value.color === c.id} disabled={disabled} onClick={() => change(setColor(value, value.color === c.id ? null : c.id))}>
              <ColorThumbnail color={c.id} />
            </Tile>
          ))}
        </div>
        {value.color && (
          <div className="mt-1 flex">
            <Slider label="Strength" value={value.colorAmount} disabled={disabled} onChange={(v) => change(setColorAmount(value, v))} />
          </div>
        )}
      </>
    );
  } else {
    body = (
      <>
        <div className="-mx-1 mt-3 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-2" role="group" aria-label="Effects">
          {EFFECTS.filter((e) => e.category === category).map((e) => (
            <Tile key={e.id} label={e.name} selected={value.items.includes(e.id)} disabled={disabled} onClick={() => change(toggleItem(value, e.id))}>
              <EffectThumbnail item={e.id} />
            </Tile>
          ))}
        </div>
        {CATEGORY_HINT[category] && <p className="text-[11px] text-ink-soft/80">{CATEGORY_HINT[category]}</p>}
      </>
    );
  }

  return (
    <section aria-label="Effects" className="animate-rise w-full rounded-3xl bg-paper/80 p-4 shadow-soft ring-1 ring-ink/5 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-ink-soft uppercase">
          <Sparkles className="size-4 text-cherry" aria-hidden />
          Effects · {partner !== undefined ? "you choose yours" : "just for you"}
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange(value.fit ? setFit(NO_EFFECT, true) : NO_EFFECT)}
            disabled={disabled || !active}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-cherry-deep ring-1 ring-cherry/25 transition-colors hover:bg-cherry/5 disabled:pointer-events-none disabled:opacity-40"
          >
            Remove all effects
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close effects"
            className="grid size-8 shrink-0 place-items-center rounded-full text-ink-soft transition-colors hover:text-cherry pointer-coarse:size-10"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Effect categories">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === category}
            onClick={() => setCategory(c.id)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors pointer-coarse:py-2 ${
              c.id === category ? "bg-ink text-paper" : "bg-paper text-ink-soft ring-1 ring-ink/10 hover:text-ink"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {body}

      {value.items.length > 0 && (
        <label className="mt-2 flex cursor-pointer items-center gap-2.5 text-xs text-ink-soft pointer-coarse:py-1.5">
          <input
            type="checkbox"
            checked={Boolean(value.fit)}
            disabled={disabled}
            onChange={(e) => change(setFit(value, e.target.checked))}
            className="size-4 shrink-0 cursor-pointer accent-cherry disabled:cursor-not-allowed"
          />
          <span>
            <span className="font-medium text-ink">Fit effects in frame</span> · zooms you out a little so ears, crowns and hoods aren&apos;t cut off (on backgrounds)
          </span>
        </label>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-ink-soft">
        <p className="inline-flex items-center gap-1.5" role="status" aria-live="polite">
          {statusLine ?? "Face tracking runs only on this device. Nothing is uploaded."}
        </p>
        {partner !== undefined && (
          <p>
            Your person: <span className="font-medium text-ink">{partner ? describeEffect(partner) : "no effect"}</span>
          </p>
        )}
      </div>
    </section>
  );
}

/** Toolbar button that opens the panel; shows a dot while an effect is on. */
export function EffectsButton({ open, active, onClick }: { open: boolean; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={open ? "Hide effects" : "Show effects"}
      title="Effects"
      className={`relative grid size-10 place-items-center rounded-full ring-1 transition-colors ${
        open ? "bg-cherry text-paper ring-cherry" : "bg-paper/70 text-ink-soft ring-ink/10 hover:text-cherry hover:ring-cherry/30"
      }`}
    >
      <Sparkles className="size-4" aria-hidden />
      {active && !open && (
        <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-cherry ring-2 ring-paper" aria-hidden />
      )}
    </button>
  );
}

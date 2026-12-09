/**
 * The live AR effects a participant can wear. Pure data: no DOM, no WebGL, so
 * it can be validated on both devices and in tests.
 *
 * A selection belongs to one participant and lives in the shared room state,
 * so both booths render the same look on the same person. `normalizeEffect`
 * keeps peers compatible by dropping anything it doesn't know, and reads the
 * Phase 4A shape (`{ look }`) too.
 *
 * Combining: every item occupies a slot and a slot holds one item, so
 * picking sunglasses replaces round glasses but keeps bunny ears. Fruit hoods
 * cover the hair, so they also clear hair items (ribbons).
 */

export type EffectCategoryId = "fruit" | "animal" | "romantic" | "accessory" | "beauty" | "color";

/** 3D characters (rendered by the shared WebGL renderer). */
export type LookId = "strawberry" | "blueberry" | "peach" | "avocado" | "banana";

/** Lightweight 2D overlays anchored to face landmarks. */
export type OverlayId =
  | "bunny"
  | "cat"
  | "puppy"
  | "bear"
  | "hearts"
  | "heart-crown"
  | "blush"
  | "sparkles"
  | "ribbons"
  | "sunglasses"
  | "round-glasses"
  | "moustache"
  | "crown";

export type EffectId = LookId | OverlayId;

export type EffectSlot = "head" | "hair" | "eyes" | "mouth" | "cheeks" | "hearts" | "sparkles";

export interface EffectDefinition {
  id: EffectId;
  name: string;
  category: EffectCategoryId;
  slot: EffectSlot;
  /** "character" = 3D hood around the head; "overlay" = 2D drawing. */
  kind: "character" | "overlay";
  /** Moves on its own (re-drawn every frame, not only on new poses). */
  animated?: boolean;
  /** Slots this item covers up, e.g. a fruit hood hides the hair. */
  blocks?: readonly EffectSlot[];
  /** Short phrase for status messages, e.g. "Growing your strawberry…". */
  loadingCopy: string;
}

export type ColorId = "film" | "peach" | "dreamy" | "vintage" | "mono";

export interface ColorDefinition {
  id: ColorId;
  name: string;
}

export type BeautyId = "smooth" | "glow" | "warm";

export interface BeautyDefinition {
  id: BeautyId;
  name: string;
  hint: string;
}

export interface EffectSelection {
  /** Worn items, at most one per slot, in catalog order. */
  items: readonly EffectId[];
  /** Live colour grade, or null for none. */
  color: ColorId | null;
  /** Colour grade strength, 0..1. */
  colorAmount: number;
  /** Beauty settings, each 0 (off) .. 1 (full). */
  beauty: Readonly<Record<BeautyId, number>>;
  /**
   * Framing assistance: zoom the person out a little so tall effects (ears,
   * crowns, fruit hoods) fit inside the photo instead of being cut off.
   */
  fit?: boolean;
}

const HOOD: readonly EffectSlot[] = ["hair"];

export const EFFECTS: readonly EffectDefinition[] = [
  { id: "strawberry", name: "Strawberry", category: "fruit", slot: "head", kind: "character", blocks: HOOD, loadingCopy: "Growing your strawberry…" },
  { id: "blueberry", name: "Blueberry", category: "fruit", slot: "head", kind: "character", blocks: HOOD, loadingCopy: "Picking your blueberry…" },
  { id: "peach", name: "Peach", category: "fruit", slot: "head", kind: "character", blocks: HOOD, loadingCopy: "Ripening your peach…" },
  { id: "avocado", name: "Avocado", category: "fruit", slot: "head", kind: "character", blocks: HOOD, loadingCopy: "Halving your avocado…" },
  { id: "banana", name: "Banana", category: "fruit", slot: "head", kind: "character", blocks: HOOD, loadingCopy: "Peeling your banana…" },
  { id: "bunny", name: "Bunny", category: "animal", slot: "head", kind: "overlay", loadingCopy: "Fluffing your bunny ears…" },
  { id: "cat", name: "Kitty", category: "animal", slot: "head", kind: "overlay", loadingCopy: "Finding your whiskers…" },
  { id: "puppy", name: "Puppy", category: "animal", slot: "head", kind: "overlay", loadingCopy: "Fetching your puppy ears…" },
  { id: "bear", name: "Bear", category: "animal", slot: "head", kind: "overlay", loadingCopy: "Waking your teddy ears…" },
  { id: "hearts", name: "Hearts", category: "romantic", slot: "hearts", kind: "overlay", animated: true, loadingCopy: "Releasing the hearts…" },
  { id: "heart-crown", name: "Heart crown", category: "romantic", slot: "head", kind: "overlay", loadingCopy: "Weaving your heart crown…" },
  { id: "blush", name: "Blush", category: "romantic", slot: "cheeks", kind: "overlay", loadingCopy: "Adding a little blush…" },
  { id: "sparkles", name: "Sparkles", category: "romantic", slot: "sparkles", kind: "overlay", animated: true, loadingCopy: "Scattering sparkles…" },
  { id: "ribbons", name: "Ribbons", category: "romantic", slot: "hair", kind: "overlay", loadingCopy: "Tying your ribbons…" },
  { id: "sunglasses", name: "Sunglasses", category: "accessory", slot: "eyes", kind: "overlay", loadingCopy: "Polishing your shades…" },
  { id: "round-glasses", name: "Round glasses", category: "accessory", slot: "eyes", kind: "overlay", loadingCopy: "Cleaning your glasses…" },
  { id: "moustache", name: "Moustache", category: "accessory", slot: "mouth", kind: "overlay", loadingCopy: "Curling your moustache…" },
  { id: "crown", name: "Crown", category: "accessory", slot: "head", kind: "overlay", loadingCopy: "Fetching your crown…" },
];

export const COLORS: readonly ColorDefinition[] = [
  { id: "film", name: "Film" },
  { id: "peach", name: "Peach" },
  { id: "dreamy", name: "Dreamy" },
  { id: "vintage", name: "Vintage" },
  { id: "mono", name: "Black & white" },
];

export const BEAUTY: readonly BeautyDefinition[] = [
  { id: "smooth", name: "Smooth skin", hint: "Softens skin, keeps eyes and lips crisp" },
  { id: "glow", name: "Soft glow", hint: "A gentle, dreamy bloom" },
  { id: "warm", name: "Warm light", hint: "Golden-hour warmth" },
];

export const LOOKS = EFFECTS.filter((e): e is EffectDefinition & { id: LookId } => e.kind === "character");

export const EFFECT_CATEGORIES: readonly { id: EffectCategoryId; label: string }[] = [
  { id: "fruit", label: "Fruits" },
  { id: "animal", label: "Animals" },
  { id: "romantic", label: "Romantic" },
  { id: "accessory", label: "Accessories" },
  { id: "beauty", label: "Beauty" },
  { id: "color", label: "Colour" },
];

const NO_BEAUTY: Readonly<Record<BeautyId, number>> = Object.freeze({ smooth: 0, glow: 0, warm: 0 });

export const NO_EFFECT: EffectSelection = Object.freeze({
  items: Object.freeze([]) as readonly EffectId[],
  color: null,
  colorAmount: 1,
  beauty: NO_BEAUTY,
});

const BY_ID = new Map<string, EffectDefinition>(EFFECTS.map((e) => [e.id, e]));
const ORDER = new Map<string, number>(EFFECTS.map((e, i) => [e.id, i]));
const COLOR_IDS = new Set<string>(COLORS.map((c) => c.id));
/** More than every slot could ever hold; bounds work on hostile input. */
const MAX_ITEMS = 12;

export function isEffectId(value: unknown): value is EffectId {
  return typeof value === "string" && BY_ID.has(value);
}

export function isLookId(value: unknown): value is LookId {
  return isEffectId(value) && BY_ID.get(value)!.kind === "character";
}

export function getEffect(id: EffectId): EffectDefinition {
  return BY_ID.get(id)!;
}

/** Back-compat name used by the renderer and status copy. */
export const getLook = getEffect;

/** Categories in display order (all have content). */
export function availableCategories(): { id: EffectCategoryId; label: string }[] {
  return [...EFFECT_CATEGORIES];
}

const amount = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : fallback;

/**
 * Resolve slot conflicts: later items win their slot, and a hood clears the
 * slots it covers. Returns the items in catalog order.
 */
function resolveItems(ids: readonly EffectId[]): EffectId[] {
  const bySlot = new Map<EffectSlot, EffectId>();
  for (const id of ids) bySlot.set(getEffect(id).slot, id);
  for (const id of [...bySlot.values()]) {
    for (const blocked of getEffect(id).blocks ?? []) bySlot.delete(blocked);
  }
  return [...bySlot.values()].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!);
}

/**
 * Accept anything (it may come from the partner's device) and return a valid
 * selection. Unknown items are dropped; numbers are clamped; never throws.
 */
export function normalizeEffect(value: unknown): EffectSelection {
  if (!value || typeof value !== "object") return NO_EFFECT;
  const v = value as Record<string, unknown>;
  const raw = Array.isArray(v.items) ? v.items.slice(0, MAX_ITEMS) : [];
  if (isLookId(v.look)) raw.push(v.look); // Phase 4A shape
  const items = resolveItems(raw.filter(isEffectId));
  const color = typeof v.color === "string" && COLOR_IDS.has(v.color) ? (v.color as ColorId) : null;
  const b = (v.beauty && typeof v.beauty === "object" ? v.beauty : {}) as Record<string, unknown>;
  const beauty = { smooth: amount(b.smooth, 0), glow: amount(b.glow, 0), warm: amount(b.warm, 0) };
  const selection: EffectSelection = { items, color, colorAmount: amount(v.colorAmount, 1), beauty };
  if (v.fit === true) selection.fit = true;
  return hasActiveEffect(selection) || selection.colorAmount !== 1 || selection.fit ? selection : NO_EFFECT;
}

/**
 * Turn an item on or off. The item just picked always wins: it replaces
 * whatever shares its slot, and anything it conflicts with (a fruit hood vs
 * ribbons) makes way for it.
 */
export function toggleItem(selection: EffectSelection, id: EffectId): EffectSelection {
  if (selection.items.includes(id)) return { ...selection, items: selection.items.filter((x) => x !== id) };
  const picked = getEffect(id);
  const kept = selection.items.filter((x) => {
    const other = getEffect(x);
    return other.slot !== picked.slot && !(other.blocks ?? []).includes(picked.slot) && !(picked.blocks ?? []).includes(other.slot);
  });
  return { ...selection, items: resolveItems([...kept, id]) };
}

export function setColor(selection: EffectSelection, color: ColorId | null): EffectSelection {
  return { ...selection, color };
}

export function setColorAmount(selection: EffectSelection, value: number): EffectSelection {
  return { ...selection, colorAmount: amount(value, 1) };
}

export function setBeauty(selection: EffectSelection, id: BeautyId, value: number): EffectSelection {
  return { ...selection, beauty: { ...selection.beauty, [id]: amount(value, 0) } };
}

export function setFit(selection: EffectSelection, fit: boolean): EffectSelection {
  const next = { ...selection };
  if (fit) next.fit = true;
  else delete next.fit;
  return next;
}

export function sameEffect(a: EffectSelection, b: EffectSelection): boolean {
  return (
    Boolean(a.fit) === Boolean(b.fit) &&
    a.items.length === b.items.length &&
    a.items.every((id, i) => id === b.items[i]) &&
    a.color === b.color &&
    a.colorAmount === b.colorAmount &&
    BEAUTY.every(({ id }) => a.beauty[id] === b.beauty[id])
  );
}

export function hasActiveEffect(selection: EffectSelection): boolean {
  return selection.items.length > 0 || hasGrade(selection);
}

/** Colour or beauty processing of the camera image itself. */
export function hasGrade(selection: EffectSelection): boolean {
  return (selection.color !== null && selection.colorAmount > 0) || BEAUTY.some(({ id }) => selection.beauty[id] > 0);
}

/** The 3D character worn, if any. */
export function characterOf(selection: EffectSelection): LookId | null {
  return (selection.items.find((id) => getEffect(id).kind === "character") as LookId | undefined) ?? null;
}

/** 2D overlays worn, in catalog order. */
export function overlaysOf(selection: EffectSelection): OverlayId[] {
  return selection.items.filter((id) => getEffect(id).kind === "overlay") as OverlayId[];
}

/** Needs face tracking (anything placed on the face, or skin smoothing). */
export function needsTracking(selection: EffectSelection): boolean {
  return selection.items.length > 0 || selection.beauty.smooth > 0;
}

/** Worn items only, e.g. "Strawberry + Sunglasses". */
export function describeItems(selection: EffectSelection): string {
  return selection.items.map((id) => getEffect(id).name).join(" + ");
}

/** Human summary, e.g. "Strawberry + Sunglasses · Film". */
export function describeEffect(selection: EffectSelection): string {
  const parts = selection.items.map((id) => getEffect(id).name);
  const extras: string[] = [];
  if (selection.color && selection.colorAmount > 0) extras.push(COLORS.find((c) => c.id === selection.color)!.name);
  if (BEAUTY.some(({ id }) => selection.beauty[id] > 0)) extras.push("Beauty");
  const head = parts.join(" + ");
  return [head, extras.join(", ")].filter(Boolean).join(" · ") || "No effect";
}

/** Status copy while engines load. */
export function loadingCopy(selection: EffectSelection): string {
  const first = selection.items[0];
  return first ? getEffect(first).loadingCopy : "Getting your look ready…";
}

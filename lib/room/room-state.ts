import type { BackgroundSelection } from "@/lib/scene/backgrounds";
import { type EffectSelection, NO_EFFECT, normalizeEffect } from "../effects/catalog.ts";

/**
 * State both participants must agree on. Every change is a serialisable
 * `RoomAction`, applied locally and sent over a `RoomChannel`. In Phase 1 the
 * channel goes nowhere; in Phase 2 it becomes a realtime connection so both
 * people see the same background and arrangement.
 */
export type Slot = "left" | "right";

export interface SlotLayout {
  /** Horizontal offset as a fraction of scene width. */
  x: number;
  /** Vertical offset as a fraction of scene height (positive = lower). */
  y: number;
  /** Size multiplier; 1 = the camera frame fills the scene height. */
  scale: number;
  /** Draw this person mirrored. Shared so both devices render identically. */
  mirror: boolean;
}

export interface RoomState {
  background: BackgroundSelection;
  layouts: Record<Slot, SlotLayout>;
  /** Each participant's live AR effect. Each person only changes their own. */
  effects: Record<Slot, EffectSelection>;
  /** Bumped on every change; on reconnect the higher revision wins. */
  rev: number;
}

export type RoomAction =
  | { type: "set-background"; background: BackgroundSelection }
  | { type: "set-layout"; slot: Slot; layout: Partial<SlotLayout> }
  | { type: "reset-layout"; slot: Slot }
  | { type: "set-effect"; slot: Slot; effect: EffectSelection }
  /** Local-only: adopt a full state received from the partner. */
  | { type: "replace"; state: RoomState };

export const LAYOUT_LIMITS = {
  x: { min: -0.35, max: 0.35 },
  y: { min: -0.25, max: 0.35 },
  scale: { min: 0.6, max: 1.6 },
} as const;

export const DEFAULT_LAYOUTS: Record<Slot, SlotLayout> = {
  left: { x: 0.03, y: 0.02, scale: 1, mirror: true },
  right: { x: -0.03, y: 0.02, scale: 1, mirror: true },
};

export const DEFAULT_EFFECTS: Record<Slot, EffectSelection> = { left: NO_EFFECT, right: NO_EFFECT };

export const INITIAL_ROOM_STATE: RoomState = {
  background: { kind: "preset", id: "pink" },
  layouts: DEFAULT_LAYOUTS,
  effects: DEFAULT_EFFECTS,
  rev: 0,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampLayout(layout: SlotLayout): SlotLayout {
  return {
    x: clamp(layout.x, LAYOUT_LIMITS.x.min, LAYOUT_LIMITS.x.max),
    y: clamp(layout.y, LAYOUT_LIMITS.y.min, LAYOUT_LIMITS.y.max),
    scale: clamp(layout.scale, LAYOUT_LIMITS.scale.min, LAYOUT_LIMITS.scale.max),
    mirror: Boolean(layout.mirror),
  };
}

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  switch (action.type) {
    case "replace":
      return action.state;
    case "set-background":
      return { ...state, background: action.background, rev: state.rev + 1 };
    case "set-layout":
      return {
        ...state,
        layouts: {
          ...state.layouts,
          [action.slot]: clampLayout({ ...state.layouts[action.slot], ...action.layout }),
        },
        rev: state.rev + 1,
      };
    case "reset-layout":
      return {
        ...state,
        layouts: { ...state.layouts, [action.slot]: { ...DEFAULT_LAYOUTS[action.slot], mirror: state.layouts[action.slot].mirror } },
        rev: state.rev + 1,
      };
    case "set-effect":
      return {
        ...state,
        effects: { ...state.effects, [action.slot]: normalizeEffect(action.effect) },
        rev: state.rev + 1,
      };
    default:
      // An action from a newer version of the app: ignore it, never crash.
      return state;
  }
}

/**
 * Make a room state received from the partner safe to adopt. A booth running
 * an older version sends no `effects`; unknown effects become "none".
 */
export function normalizeRoomState(state: RoomState): RoomState {
  const effects = (state as Partial<RoomState>).effects;
  return {
    ...state,
    effects: { left: normalizeEffect(effects?.left), right: normalizeEffect(effects?.right) },
  };
}

/** Transport for room actions. Phase 2 implements this over the network. */
export interface RoomChannel {
  send(action: RoomAction): void;
  subscribe(listener: (action: RoomAction) => void): () => void;
}

/** Phase 1: a booth with only one real participant shares with no one. */
export const localOnlyChannel: RoomChannel = {
  send() {},
  subscribe() {
    return () => {};
  },
};

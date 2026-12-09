import type { StripDesign } from "@/lib/strip/renderStrip";
import type { BackgroundSelection } from "@/lib/scene/backgrounds";
import type { RoomAction, RoomState, Slot, SlotLayout } from "./room-state";

/**
 * Everything the two booths say to each other (besides WebRTC signalling).
 * Sent over the WebRTC data channel when it's open, otherwise over the private
 * Supabase Realtime channel. Large binaries (photos) use the data channel only.
 */

/** Frozen at session start so both devices compose with identical inputs. */
export interface SharedSession {
  id: string;
  /** Countdown start, in the authority's (room creator's) clock, epoch ms. */
  startAt: number;
  background: BackgroundSelection;
  layouts: Record<Slot, SlotLayout>;
  dateLabel: string;
}

export type StripDesignPatch = Partial<Omit<StripDesign, "dateLabel">>;

export type PeerMessage =
  | { t: "room-action"; action: RoomAction }
  | { t: "room-sync"; state: RoomState }
  | { t: "ping"; id: number; sent: number }
  | { t: "pong"; id: number; sent: number; authority: number }
  | { t: "session-start"; session: SharedSession }
  | { t: "session-abort"; sessionId: string; reason: string }
  | { t: "strip-design"; design: StripDesignPatch }
  | { t: "strip-sync"; design: StripDesign }
  | { t: "strip-request"; requestId: string; design: StripDesign }
  | { t: "retake" };

export type BlobMeta =
  /** A participant's own full-quality layer for shot `index`. */
  | {
      kind: "layer";
      sessionId: string;
      index: number;
      cutout: boolean;
      /** Where the camera image sits in the layer image (AR headroom); validated on receipt. */
      content?: { x: number; y: number; width: number; height: number };
    }
  /** The canonical composited photo for shot `index`. */
  | { kind: "shot"; sessionId: string; index: number }
  /** A custom background the sender consented to share. */
  | { kind: "background"; assetId: string }
  /** The authority's rendering of the final strip, for an identical download. */
  | { kind: "strip"; requestId: string };

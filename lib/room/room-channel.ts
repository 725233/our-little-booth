import type { PeerMessage } from "./protocol.ts";
import type { RoomChannel, Slot, SlotLayout } from "./room-state.ts";

/** The slice of RoomConnection the channel needs (keeps this testable). */
export interface RoomMessenger {
  send(message: PeerMessage): void;
  onMessage(listener: (message: PeerMessage) => void): () => void;
}

/**
 * Room actions over the connection; layout drags are coalesced to ~20/s.
 * Each person chooses their own effect, so the partner can't change ours.
 */
export function createRoomChannel(connection: RoomMessenger, ownSlot: Slot): RoomChannel {
  const pending = new Map<Slot, Partial<SlotLayout>>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    for (const [slot, layout] of pending) {
      connection.send({ t: "room-action", action: { type: "set-layout", slot, layout } });
    }
    pending.clear();
  };
  return {
    send(action) {
      if (action.type === "set-layout") {
        pending.set(action.slot, { ...pending.get(action.slot), ...action.layout });
        timer ??= setTimeout(flush, 50);
        return;
      }
      connection.send({ t: "room-action", action });
    },
    subscribe(listener) {
      return connection.onMessage((m) => {
        if (m.t !== "room-action" || m.action.type === "replace") return;
        if (m.action.type === "set-effect" && m.action.slot === ownSlot) return;
        listener(m.action);
      });
    },
  };
}

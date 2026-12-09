"use client";

import { useCallback, useEffect, useReducer } from "react";
import {
  INITIAL_ROOM_STATE,
  localOnlyChannel,
  type RoomAction,
  type RoomChannel,
  type RoomState,
  roomReducer,
} from "@/lib/room/room-state";

/**
 * Shared booth state. Local changes are applied immediately and broadcast;
 * remote changes arriving on the channel are applied the same way.
 */
export function useRoomState(channel: RoomChannel = localOnlyChannel) {
  const [state, apply] = useReducer(roomReducer, INITIAL_ROOM_STATE);

  useEffect(() => channel.subscribe(apply), [channel]);

  const dispatch = useCallback(
    (action: RoomAction) => {
      apply(action);
      if (action.type !== "replace") channel.send(action);
    },
    [channel],
  );

  /** Adopt a full state from the partner (local only, never re-broadcast). */
  const replace = useCallback((next: RoomState) => apply({ type: "replace", state: next }), []);

  return [state, dispatch, replace] as const;
}

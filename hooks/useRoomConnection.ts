"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Slot } from "@/lib/room/room-state";
import { fetchIceConfig } from "@/lib/rtc/ice";
import { RoomConnection } from "@/lib/rtc/room-connection";
import { getSupabase } from "@/lib/supabase/client";

/** Owns a RoomConnection for the lifetime of the room view. */
export function useRoomConnection({
  roomId,
  userId,
  slot,
  isAuthority,
}: {
  roomId: string;
  userId: string;
  slot: Slot;
  isAuthority: boolean;
}) {
  // Construction has no side effects; connecting happens in the effect.
  const connection = useMemo(
    () =>
      new RoomConnection({
        supabase: getSupabase(),
        roomId,
        userId,
        slot,
        isAuthority,
        getIceConfig: fetchIceConfig,
      }),
    [roomId, userId, slot, isAuthority],
  );

  useEffect(() => {
    void connection.connect();
    // Leave presence promptly when the tab closes, so the partner sees it.
    const onPageHide = () => connection.destroy();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      connection.destroy();
    };
  }, [connection]);

  const snapshot = useSyncExternalStore(connection.subscribe, connection.getSnapshot, connection.getSnapshot);
  return { connection, snapshot };
}

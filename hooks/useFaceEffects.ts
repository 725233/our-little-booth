"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  acquireEffects,
  getEffectsSnapshot,
  getServerEffectsSnapshot,
  releaseEffects,
  subscribeEffects,
} from "@/lib/effects/effects-store";

/**
 * Holds the AR effect engines while `enabled` (someone in the booth wears an
 * effect), releasing them after. Loading starts only when first needed.
 */
export function useFaceEffects(enabled: boolean) {
  const snapshot = useSyncExternalStore(subscribeEffects, getEffectsSnapshot, getServerEffectsSnapshot);

  useEffect(() => {
    if (!enabled) return;
    acquireEffects();
    return releaseEffects;
  }, [enabled]);

  return snapshot;
}

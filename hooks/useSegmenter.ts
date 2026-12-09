"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  acquireSegmenter,
  getSegmenterSnapshot,
  getServerSegmenterSnapshot,
  releaseSegmenter,
  subscribeSegmenter,
} from "@/lib/segmentation/segmenter-store";

/** Holds the shared person segmenter while `enabled`, releasing it after. */
export function useSegmenter(enabled: boolean) {
  const snapshot = useSyncExternalStore(subscribeSegmenter, getSegmenterSnapshot, getServerSegmenterSnapshot);

  useEffect(() => {
    if (!enabled) return;
    acquireSegmenter();
    return releaseSegmenter;
  }, [enabled]);

  return snapshot;
}

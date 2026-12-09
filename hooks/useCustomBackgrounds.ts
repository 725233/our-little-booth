"use client";

import { useCallback, useState } from "react";
import { imageFileToBackground } from "@/lib/scene/backgrounds";
import { SCENE_HEIGHT, SCENE_WIDTH } from "@/lib/scene/compositor";

export type CustomOrigin = "me" | "partner";

export interface CustomBackground {
  canvas: HTMLCanvasElement;
  origin: CustomOrigin;
  /** For "me": whether the partner has received it (after consent). */
  shared: boolean;
}

function newAssetId(): string {
  return `custom-${crypto.randomUUID()}`;
}

/**
 * Uploaded background images, decoded into scene-sized canvases and kept in
 * memory only. Room state refers to them by id. At most one of your own and
 * one from your partner are kept, so old images can be garbage-collected.
 */
export function useCustomBackgrounds() {
  const [entries, setEntries] = useState<ReadonlyMap<string, CustomBackground>>(() => new Map());

  const keepLatest = (prev: ReadonlyMap<string, CustomBackground>, id: string, entry: CustomBackground) => {
    const next = new Map([...prev].filter(([, e]) => e.origin !== entry.origin));
    next.set(id, entry);
    return next;
  };

  const addFromFile = useCallback(async (file: File): Promise<string> => {
    const canvas = await imageFileToBackground(file, SCENE_WIDTH, SCENE_HEIGHT);
    const id = newAssetId();
    setEntries((prev) => keepLatest(prev, id, { canvas, origin: "me", shared: false }));
    return id;
  }, []);

  /** Store an image your partner chose to share with you. */
  const addFromPartner = useCallback(async (assetId: string, blob: Blob) => {
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = SCENE_WIDTH;
      canvas.height = SCENE_HEIGHT;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, SCENE_WIDTH, SCENE_HEIGHT);
      setEntries((prev) => keepLatest(prev, assetId, { canvas, origin: "partner", shared: true }));
    } finally {
      bitmap.close();
    }
  }, []);

  const markShared = useCallback((assetId: string) => {
    setEntries((prev) => {
      const entry = prev.get(assetId);
      if (!entry || entry.shared) return prev;
      const next = new Map(prev);
      next.set(assetId, { ...entry, shared: true });
      return next;
    });
  }, []);

  // Plain id → canvas view, for the renderer.
  const images = new Map([...entries].map(([id, e]) => [id, e.canvas] as const));

  return { entries, images, addFromFile, addFromPartner, markShared };
}

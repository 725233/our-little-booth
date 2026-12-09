"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CameraStatus =
  | "idle"
  | "requesting"
  | "ready"
  | "denied"
  | "not-found"
  | "in-use"
  | "insecure"
  | "unsupported"
  | "error";

export interface CameraError {
  title: string;
  message: string;
}

const CAMERA_ERRORS: Record<Exclude<CameraStatus, "idle" | "requesting" | "ready">, CameraError> = {
  denied: {
    title: "Camera access was blocked",
    message:
      "Allow camera access from the icon in your browser's address bar, then try again. Your video never leaves this device.",
  },
  "not-found": {
    title: "No camera found",
    message: "Connect a webcam or check that your device's camera is enabled, then try again.",
  },
  "in-use": {
    title: "Camera is busy",
    message: "Another app or tab may be using your camera. Close it and try again.",
  },
  insecure: {
    title: "A secure connection is needed",
    message: "Browsers only allow cameras on https:// or localhost. Open the booth from a secure address.",
  },
  unsupported: {
    title: "Camera not supported",
    message: "This browser can't access cameras. Try a recent version of Chrome, Safari, Edge or Firefox.",
  },
  error: {
    title: "Something went wrong",
    message: "We couldn't start your camera. Please try again.",
  },
};

function classify(error: unknown): Exclude<CameraStatus, "idle" | "requesting" | "ready"> {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "not-found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "in-use";
    default:
      return "error";
  }
}

export interface CameraOptions {
  /** Also capture the microphone (for live calls). Falls back to video-only. */
  audio?: boolean;
  /** Prefer a lighter stream on phones (used when also sending video). */
  lightweight?: boolean;
}

function isCoarsePointer(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
}

/**
 * Manages the local webcam (and optionally microphone). The stream lives only
 * in memory and is attached to the returned `videoRef`; it is stopped on
 * `stop()` and on unmount so the camera light turns off as soon as it isn't
 * needed.
 */
export function useCamera({ audio = false, lightweight = false }: CameraOptions = {}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micAvailable, setMicAvailable] = useState(false);
  const [micOn, setMicOnState] = useState(true);
  const [cameraOn, setCameraOnState] = useState(true);
  const micOnRef = useRef(true);
  const cameraOnRef = useRef(true);

  /** Callback ref: (re)attaches the live stream whenever a <video> mounts. */
  const videoRef = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  /** The current <video> element, for capturing frames. */
  const getVideo = useCallback(() => videoElRef.current, []);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoElRef.current) videoElRef.current.srcObject = null;
    setStream(null);
    setStatus("idle");
  }, []);

  const start = useCallback(async () => {
    if (!window.isSecureContext) {
      setStatus("insecure");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("unsupported");
      return;
    }
    if (streamRef.current) {
      setStatus("ready");
      return;
    }

    setStatus("requesting");
    const light = lightweight && isCoarsePointer();
    const video: MediaTrackConstraints = {
      facingMode: "user",
      width: { ideal: light ? 640 : 1280 },
      height: { ideal: light ? 480 : 960 },
      frameRate: { ideal: lightweight ? 24 : 30 },
    };
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    try {
      let next: MediaStream;
      try {
        next = await navigator.mediaDevices.getUserMedia({ video, audio: audio ? audioConstraints : false });
      } catch (error) {
        // Mic refused or missing? Carry on with the camera alone.
        if (!audio) throw error;
        next = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
      streamRef.current = next;
      const hasMic = next.getAudioTracks().length > 0;
      setMicAvailable(hasMic);

      // Apply the current toggles to the fresh tracks.
      next.getAudioTracks().forEach((t) => (t.enabled = micOnRef.current));
      next.getVideoTracks().forEach((t) => (t.enabled = cameraOnRef.current));

      // If the camera is unplugged or revoked mid-session, tell the user.
      next.getVideoTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (streamRef.current === next) {
            streamRef.current = null;
            setStream(null);
            setStatus("error");
          }
        });
      });

      const el = videoElRef.current;
      if (el) {
        el.srcObject = next;
        await el.play().catch(() => {
          /* autoplay with muted+playsInline normally succeeds; ignore */
        });
      }
      setStream(next);
      setStatus("ready");
    } catch (error) {
      setStatus(classify(error));
    }
  }, [audio, lightweight]);

  const setMicOn = useCallback((on: boolean) => {
    micOnRef.current = on;
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = on));
    setMicOnState(on);
  }, []);

  const setCameraOn = useCallback((on: boolean) => {
    cameraOnRef.current = on;
    streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = on));
    setCameraOnState(on);
  }, []);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const error =
    status === "idle" || status === "requesting" || status === "ready" ? null : CAMERA_ERRORS[status];

  return {
    videoRef,
    getVideo,
    status,
    error,
    start,
    stop,
    stream,
    micAvailable,
    micOn,
    cameraOn,
    setMicOn,
    setCameraOn,
  };
}

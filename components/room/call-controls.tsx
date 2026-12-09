"use client";

import { Mic, MicOff, Video, VideoOff } from "lucide-react";

const base =
  "grid size-10 place-items-center rounded-full ring-1 transition-colors disabled:opacity-40 disabled:pointer-events-none";

export function CallControls({
  micOn,
  micAvailable,
  cameraOn,
  cameraReady,
  onToggleMic,
  onToggleCamera,
}: {
  micOn: boolean;
  micAvailable: boolean;
  cameraOn: boolean;
  cameraReady: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Call controls">
      <button
        type="button"
        onClick={onToggleMic}
        disabled={!micAvailable}
        aria-pressed={!micOn}
        aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
        title={micAvailable ? (micOn ? "Mute microphone" : "Unmute microphone") : "No microphone access"}
        className={`${base} ${micOn ? "bg-paper/70 text-ink-soft ring-ink/10 hover:text-cherry" : "bg-cherry text-paper ring-cherry"}`}
      >
        {micOn && micAvailable ? <Mic className="size-4" aria-hidden /> : <MicOff className="size-4" aria-hidden />}
      </button>
      <button
        type="button"
        onClick={onToggleCamera}
        disabled={!cameraReady}
        aria-pressed={!cameraOn}
        aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
        title={cameraOn ? "Turn camera off" : "Turn camera on"}
        className={`${base} ${cameraOn ? "bg-paper/70 text-ink-soft ring-ink/10 hover:text-cherry" : "bg-cherry text-paper ring-cherry"}`}
      >
        {cameraOn ? <Video className="size-4" aria-hidden /> : <VideoOff className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

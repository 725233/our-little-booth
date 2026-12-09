"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { COUNTDOWN_SECONDS, REVIEW_MS, SHOT_COUNT } from "@/lib/booth/config";
import {
  createSchedule,
  positionAt,
  type SchedulePosition,
  type ShotSchedule,
  shotFireTime,
} from "@/lib/booth/schedule";

interface Options {
  /** Capture shot `index`. Return `false` to abort the whole sequence. */
  onShot: (index: number) => boolean | void;
  onTick?: (secondsLeft: number, shot: number) => void;
  onFinish: () => void;
}

function samePosition(a: SchedulePosition | null, b: SchedulePosition): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === "countdown" && b.kind === "countdown") {
    return a.shot === b.shot && a.secondsLeft === b.secondsLeft;
  }
  if (a.kind === "review" && b.kind === "review") return a.shot === b.shot;
  return a.kind !== "waiting";
}

/**
 * Runs a countdown + capture sequence from a `ShotSchedule`. Progress is
 * derived from the wall clock each tick, never accumulated, so it can't drift
 * and a peer with the same schedule would see the same countdown.
 */
export function useShotSequence({ onShot, onTick, onFinish }: Options) {
  const [schedule, setSchedule] = useState<ShotSchedule | null>(null);
  const [position, setPosition] = useState<SchedulePosition | null>(null);

  const fireShot = useEffectEvent((index: number) => onShot(index) !== false);
  const fireTick = useEffectEvent((seconds: number, shot: number) => onTick?.(seconds, shot));
  const fireFinish = useEffectEvent(() => onFinish());

  useEffect(() => {
    if (!schedule) return;
    let fired = -1;
    let lastTick = "";

    const step = () => {
      const now = Date.now();
      // Fire every shot whose moment has arrived (normally exactly one).
      while (fired + 1 < schedule.shots && now >= shotFireTime(schedule, fired + 1)) {
        fired += 1;
        if (!fireShot(fired)) {
          clearInterval(timer);
          setSchedule(null);
          setPosition(null);
          return;
        }
      }

      const next = positionAt(schedule, now);
      setPosition((prev) => (samePosition(prev, next) ? prev : next));

      if (next.kind === "countdown") {
        const key = `${next.shot}:${next.secondsLeft}`;
        if (key !== lastTick) {
          lastTick = key;
          fireTick(next.secondsLeft, next.shot);
        }
      }

      if (next.kind === "finished") {
        clearInterval(timer);
        setSchedule(null);
        fireFinish();
      }
    };

    // An interval (not rAF) keeps ticking, throttled, if the tab is hidden.
    const timer = setInterval(step, 50);
    step();
    return () => clearInterval(timer);
  }, [schedule]);

  /**
   * Begin a session. Pass `startAt` (local epoch ms) to follow a shared
   * schedule, e.g. one announced by the other participant.
   */
  const start = useCallback((startAt?: number) => {
    setPosition(null);
    setSchedule(createSchedule(startAt ?? Date.now() + 600, SHOT_COUNT, COUNTDOWN_SECONDS, REVIEW_MS));
  }, []);

  const cancel = useCallback(() => {
    setSchedule(null);
    setPosition(null);
  }, []);

  return { position, running: schedule !== null, start, cancel };
}

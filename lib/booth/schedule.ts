/**
 * A photo session is described entirely by a start timestamp plus fixed
 * timings. Any device that knows the same `startAt` (in epoch milliseconds)
 * derives the same countdown, so in Phase 2 both participants can receive one
 * schedule over the network and shoot in sync without streaming ticks.
 */
export interface ShotSchedule {
  startAt: number;
  shots: number;
  countdownMs: number;
  reviewMs: number;
}

export type SchedulePosition =
  | { kind: "waiting"; msUntilStart: number }
  | { kind: "countdown"; shot: number; secondsLeft: number }
  | { kind: "review"; shot: number }
  | { kind: "finished" };

export function createSchedule(
  startAt: number,
  shots: number,
  countdownSeconds: number,
  reviewMs: number,
): ShotSchedule {
  return { startAt, shots, countdownMs: countdownSeconds * 1000, reviewMs };
}

/** Epoch ms at which shot `index` (0-based) fires. */
export function shotFireTime(schedule: ShotSchedule, index: number): number {
  const { startAt, countdownMs, reviewMs } = schedule;
  return startAt + (index + 1) * countdownMs + index * reviewMs;
}

/** Epoch ms at which the whole session is over (after the last review). */
export function scheduleEnd(schedule: ShotSchedule): number {
  return shotFireTime(schedule, schedule.shots - 1) + schedule.reviewMs;
}

export function positionAt(schedule: ShotSchedule, now: number): SchedulePosition {
  if (now < schedule.startAt) {
    return { kind: "waiting", msUntilStart: schedule.startAt - now };
  }
  const cycle = schedule.countdownMs + schedule.reviewMs;
  const elapsed = now - schedule.startAt;
  const shot = Math.floor(elapsed / cycle);
  if (shot >= schedule.shots) return { kind: "finished" };

  const intoCycle = elapsed - shot * cycle;
  if (intoCycle < schedule.countdownMs) {
    const secondsLeft = Math.ceil((schedule.countdownMs - intoCycle) / 1000);
    return { kind: "countdown", shot, secondsLeft };
  }
  return { kind: "review", shot };
}

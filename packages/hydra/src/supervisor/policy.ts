const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;

export type RestartSettings = {
  backoffMs: readonly number[];
  cooldownMs: number;
  healthyMs: number;
  maxRestarts: number;
  windowMs: number;
};

export type Track = {
  crashLoopUntil?: number;
  failures: number;
  nextAttemptAt: number;
  restarts: readonly number[];
  upSince?: number;
};

export type Verdict = "cooling" | "crash-loop" | "healthy" | "restart" | "wait";

export const DEFAULT_RESTART: RestartSettings = {
  backoffMs: [5 * MS_PER_SECOND, 15 * MS_PER_SECOND, MS_PER_MINUTE, 5 * MS_PER_MINUTE],
  cooldownMs: 30 * MS_PER_MINUTE,
  healthyMs: 10 * MS_PER_MINUTE,
  maxRestarts: 5,
  windowMs: 20 * MS_PER_MINUTE,
};

export const FRESH_TRACK: Track = { failures: 0, nextAttemptAt: 0, restarts: [] };

export function observe(
  track: Track,
  alive: boolean,
  now: number,
  settings: RestartSettings = DEFAULT_RESTART,
): { track: Track; verdict: Verdict } {
  if (alive) return { track: aliveTrack(track, now, settings), verdict: "healthy" };

  const down: Track = { ...track, upSince: undefined };
  if (down.crashLoopUntil !== undefined && now < down.crashLoopUntil) return { track: down, verdict: "cooling" };

  const cooled: Track =
    down.crashLoopUntil === undefined ? down : { ...FRESH_TRACK, nextAttemptAt: down.nextAttemptAt };
  const recent = cooled.restarts.filter((at) => now - at < settings.windowMs);
  if (recent.length >= settings.maxRestarts) {
    return { track: { ...cooled, crashLoopUntil: now + settings.cooldownMs, restarts: recent }, verdict: "crash-loop" };
  }
  if (now < cooled.nextAttemptAt) return { track: { ...cooled, restarts: recent }, verdict: "wait" };

  const delay = settings.backoffMs[Math.min(cooled.failures, settings.backoffMs.length - 1)] ?? 0;
  return {
    track: { failures: cooled.failures + 1, nextAttemptAt: now + delay, restarts: [...recent, now] },
    verdict: "restart",
  };
}

function aliveTrack(track: Track, now: number, settings: RestartSettings): Track {
  const upSince = track.upSince ?? now;
  if (now - upSince >= settings.healthyMs) return { ...FRESH_TRACK, upSince };
  return { ...track, crashLoopUntil: undefined, upSince };
}

import { describe, expect, test } from "bun:test";
import { DEFAULT_RESTART, FRESH_TRACK, observe, type RestartSettings, type Track } from "../src/supervisor/policy";

const SECOND = 1_000;
const START = 1_000_000;
const SETTINGS: RestartSettings = {
  backoffMs: [5 * SECOND, 15 * SECOND, 60 * SECOND],
  cooldownMs: 120 * SECOND,
  healthyMs: 100 * SECOND,
  maxRestarts: 3,
  windowMs: 300 * SECOND,
};

function down(track: Track, at: number) {
  return observe(track, false, at, SETTINGS);
}

describe("restart policy", () => {
  test("leaves a running runner alone", () => {
    expect(observe(FRESH_TRACK, true, START, SETTINGS).verdict).toBe("healthy");
  });

  test("restarts a runner that is down at once, then waits out the backoff before the next attempt", () => {
    const first = down(FRESH_TRACK, START);
    const early = down(first.track, START + 4 * SECOND);
    const later = down(early.track, START + 5 * SECOND);

    expect([first.verdict, early.verdict, later.verdict]).toEqual(["restart", "wait", "restart"]);
  });

  test("lengthens the backoff with every failed attempt, up to the last step", () => {
    let track = FRESH_TRACK;
    const delays: number[] = [];
    let at = START;
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = down(track, at);
      expect(result.verdict).toBe("restart");
      delays.push(result.track.nextAttemptAt - at);
      track = result.track;
      at = result.track.nextAttemptAt;
    }

    expect(delays).toEqual([5 * SECOND, 15 * SECOND, 60 * SECOND]);
  });

  test("calls it a crash loop after maxRestarts attempts inside the window, and leaves it alone for the cooldown", () => {
    let track = FRESH_TRACK;
    let at = START;
    for (let attempt = 0; attempt < SETTINGS.maxRestarts; attempt++) {
      track = down(track, at).track;
      at = track.nextAttemptAt;
    }

    const looping = down(track, at);
    const cooling = down(looping.track, at + SECOND);
    const retry = down(cooling.track, at + SETTINGS.cooldownMs);

    expect([looping.verdict, cooling.verdict, retry.verdict]).toEqual(["crash-loop", "cooling", "restart"]);
    expect(retry.track.failures).toBe(1);
  });

  test("forgets old restarts once they leave the window", () => {
    const old: Track = { failures: 2, nextAttemptAt: START, restarts: [START - 400 * SECOND, START - 350 * SECOND] };

    const result = down(old, START);

    expect(result.verdict).toBe("restart");
    expect(result.track.restarts).toEqual([START]);
  });

  test("forgets its failures once the runner has stayed up for the healthy time", () => {
    const failing: Track = { failures: 4, nextAttemptAt: START, restarts: [START - SECOND] };

    const up = observe(failing, true, START, SETTINGS);
    const stillUp = observe(up.track, true, START + SETTINGS.healthyMs, SETTINGS);

    expect(up.track.failures).toBe(4);
    expect(stillUp.track.failures).toBe(0);
    expect(stillUp.track.restarts).toEqual([]);
  });

  test("clears a crash loop when someone brings the runner up by hand", () => {
    const looping: Track = { ...FRESH_TRACK, crashLoopUntil: START + SETTINGS.cooldownMs };

    expect(observe(looping, true, START, SETTINGS).track.crashLoopUntil).toBeUndefined();
  });

  test("with the default settings, a runner that dies at once reaches a crash loop instead of restarting for ever", () => {
    const verdicts: string[] = [];
    let track = FRESH_TRACK;
    for (let at = START; at < START + 60 * 60 * SECOND; at += 15 * SECOND) {
      const result = observe(track, false, at);
      track = result.track;
      if (result.verdict === "restart" || result.verdict === "crash-loop") verdicts.push(result.verdict);
    }

    expect(verdicts.indexOf("crash-loop")).toBe(DEFAULT_RESTART.maxRestarts);
    expect(verdicts.filter((verdict) => verdict === "crash-loop")).toHaveLength(2);
  });

  test("ships defaults with a growing backoff that ends below the cooldown", () => {
    expect([...DEFAULT_RESTART.backoffMs].sort((a, b) => a - b)).toEqual([...DEFAULT_RESTART.backoffMs]);
    expect(DEFAULT_RESTART.backoffMs.at(-1)).toBeLessThan(DEFAULT_RESTART.cooldownMs);
  });
});

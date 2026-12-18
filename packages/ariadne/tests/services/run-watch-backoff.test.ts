import { describe, expect, test } from "bun:test";
import {
  WATCH_BACKOFF_CAP_SECONDS as CAP_SECONDS,
  STATE_CHANGED,
  TRYING_AGAIN,
  watchLoop,
} from "../../src/services/run-watch/loop";
import type { PassResult } from "../../src/services/run-watch/pass";
import { type FakeWatch, fakeWatch, reportPass, STOPPED } from "../helpers/run-watch";

const MS_PER_SECOND = 1000;
const DEFAULT_INTERVAL_SECONDS = 60;
const KILLED_EXIT = 137;
const MANY_FAILURES = 20;
const NO_REPORT: PassResult = { exitCode: KILLED_EXIT, kind: "none" };
const DEFAULT_DELAYS = [60, 120, 240, 480, 960, 1920, 3600, 3600];
const RETRY_LINE = "; trying again in ";

function failedReport(reason = "git failed"): PassResult {
  return reportPass({ reason, state: "failed" });
}

function gapsBetweenStarts(fake: FakeWatch): number[] {
  return fake.starts.slice(1).map((start, index) => (start.at - (fake.starts[index]?.at ?? 0)) / MS_PER_SECOND);
}

function idleSteps(delays: readonly number[], interval: number): number {
  return delays.reduce((sum, delay) => sum + Math.ceil(delay / interval), 0);
}

describe("the watch after failed passes", () => {
  test("starts each next pass min(interval x 2^(n-1), 3600) seconds after the n-th failed pass in a row", async () => {
    const passes = DEFAULT_DELAYS.map((_, index) => (index % 2 === 0 ? failedReport() : NO_REPORT));
    const fake = fakeWatch([...passes, failedReport()], { waits: idleSteps(DEFAULT_DELAYS, DEFAULT_INTERVAL_SECONDS) });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(gapsBetweenStarts(fake)).toEqual(DEFAULT_DELAYS);
    expect(fake.lines.filter((line) => line.includes(RETRY_LINE))).toEqual([
      "the pass ended failed: git failed; trying again in 60s",
      "the pass exited with code 137 without a report; trying again in 120s",
      "the pass ended failed: git failed; trying again in 240s",
      "the pass exited with code 137 without a report; trying again in 480s",
      "the pass ended failed: git failed; trying again in 960s",
      "the pass exited with code 137 without a report; trying again in 1920s",
      "the pass ended failed: git failed; trying again in 3600s",
      "the pass exited with code 137 without a report; trying again in 3600s",
      "the pass ended failed: git failed; trying again in 3600s",
    ]);
    expect(fake.lines).toContain(`watch pass 9 (${TRYING_AGAIN})`);
    expect(fake.lines.some((line) => line.includes("passes in a row failed"))).toBe(false);
  });

  test("ends its last idle step exactly at the cap when the interval does not divide it", async () => {
    const interval = 1000;
    const delays = [1000, 2000, CAP_SECONDS, CAP_SECONDS];
    const fake = fakeWatch([failedReport(), failedReport(), failedReport(), failedReport(), failedReport()], {
      intervalSeconds: interval,
      waits: idleSteps(delays, interval),
    });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(gapsBetweenStarts(fake)).toEqual(delays);
    const lastStep = (CAP_SECONDS % interval) * MS_PER_SECOND;
    const capped = delays.filter((delay) => delay === CAP_SECONDS);
    expect(fake.waits.filter((ms) => ms !== interval * MS_PER_SECOND)).toEqual(capped.map(() => lastStep));
  });

  test("starts a pass at once when the watched state changes during the backoff", async () => {
    const fake = fakeWatch([failedReport(), failedReport(), reportPass()], {
      onWait: (count) => {
        if (count === 2) fake.setSignature("a person fixed the worktree");
      },
      waits: 3,
    });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(gapsBetweenStarts(fake)).toEqual([60, 60]);
    expect(fake.lines).toContain(`watch pass 3 (${STATE_CHANGED})`);
  });

  test("never ends the watch, however many passes fail", async () => {
    const failures = Array.from({ length: MANY_FAILURES }, () => NO_REPORT);
    const fake = fakeWatch(failures, { intervalSeconds: CAP_SECONDS, waits: failures.length - 1 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(failures.length);
    expect(new Set(gapsBetweenStarts(fake))).toEqual(new Set([CAP_SECONDS]));
  });
});

import { describe, expect, test } from "bun:test";
import { didWork } from "../../src/services/run-watch/classify";
import { watchLoop } from "../../src/services/run-watch/loop";
import { fakeWatch, reportOf, reportPass, STOPPED, taskEntry } from "../helpers/run-watch";

const TURNS = 2;

describe("the watch's count of work", () => {
  test("counts a skipped task as no work, like an unavailable one, whatever turns it took", () => {
    expect(didWork(reportOf({ tasks: [taskEntry("a", "skipped", TURNS)] }))).toBe(false);
    expect(didWork(reportOf({ tasks: [taskEntry("a", "unavailable", TURNS)] }))).toBe(false);
    expect(didWork(reportOf({ tasks: [taskEntry("a", "skipped", TURNS), taskEntry("b", "blocked", 1)] }))).toBe(true);
  });

  test("starts no further pass by itself after a pass whose only results are skipped tasks", async () => {
    const fake = fakeWatch(
      [
        () => {
          fake.setSignature("recovery rewrote the skipped lease");
          return reportPass({ tasks: [taskEntry("a", "skipped", TURNS), taskEntry("b", "skipped", 0)] });
        },
      ],
      { waits: 2 },
    );

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(1);
  });
});

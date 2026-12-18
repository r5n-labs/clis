import { describe, expect, test } from "bun:test";
import { UNAVAILABLE_DUE, UNAVAILABLE_RETRY_MS, watchLoop } from "../../src/services/run-watch/loop";
import { fakeWatch, reportPass, STOPPED, taskEntry } from "../helpers/run-watch";

const MS_PER_SECOND = 1000;
const DEFAULT_INTERVAL_MS = 60 * MS_PER_SECOND;
const IDLE_CHECKS = 4;
const UNAVAILABLE_WAITS = UNAVAILABLE_RETRY_MS / DEFAULT_INTERVAL_MS;
const EXIT_WARNING = "run.notify exited 1; its output is in /work/notify.log";
const TIMEOUT_WARNING = "run.notify did not end within 10 s and was stopped; its output is in /work/notify.log";

function idle(): ReturnType<typeof reportPass> {
  return reportPass();
}

describe("the watch and queued notifications", () => {
  test("delivers due notifications between passes and starts no pass for them while the signature is unchanged", async () => {
    const fake = fakeWatch([idle()], { waits: IDLE_CHECKS });
    fake.setNotificationsDue(() => true);
    fake.setDeliver(() => ({ delivered: 2, failures: [] }));

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(1);
    expect(fake.deliveries).toHaveLength(IDLE_CHECKS + 1);
    expect(fake.lines.filter((line) => line.startsWith("delivered "))).toEqual(
      Array(IDLE_CHECKS + 1).fill("delivered 2 queued notification(s)"),
    );
  });

  test("calls no delivery while nothing is due", async () => {
    const fake = fakeWatch([idle()], { waits: IDLE_CHECKS });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.deliveries).toEqual([]);
    expect(fake.lines.some((line) => line.startsWith("delivered "))).toBe(false);
  });

  test("retries an unavailable task only 15 minutes after the pass that left it, however often notifications are due", async () => {
    const unavailable = reportPass({ tasks: [taskEntry("a", "unavailable", 1)] });
    const fake = fakeWatch([unavailable, idle()], { waits: UNAVAILABLE_WAITS + 1 });
    fake.setNotificationsDue(() => true);

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(2);
    const [first, second] = fake.starts;
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBe(UNAVAILABLE_RETRY_MS);
    expect(fake.lines).toContain(`watch pass 2 (${UNAVAILABLE_DUE})`);
    expect(fake.deliveries.length).toBeGreaterThanOrEqual(UNAVAILABLE_WAITS);
  });

  test("starts no pass for a skipped task whose notification is due", async () => {
    const skipped = reportPass({ tasks: [taskEntry("s", "skipped", 1)] });
    const fake = fakeWatch([skipped], { waits: IDLE_CHECKS });
    fake.setNotificationsDue(() => true);

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(1);
    expect(fake.deliveries).toHaveLength(IDLE_CHECKS + 1);
  });

  test("logs each failure cause once until a delivery succeeds, then again when it fails anew", async () => {
    const results = [
      { delivered: 0, failures: [{ cause: "exit" as const, warning: EXIT_WARNING }] },
      { delivered: 0, failures: [{ cause: "exit" as const, warning: EXIT_WARNING }] },
      { delivered: 0, failures: [{ cause: "timeout" as const, warning: TIMEOUT_WARNING }] },
      { delivered: 1, failures: [] },
      { delivered: 0, failures: [{ cause: "exit" as const, warning: EXIT_WARNING }] },
    ];
    const fake = fakeWatch([idle()], { waits: results.length - 1 });
    fake.setNotificationsDue(() => true);
    fake.setDeliver(() => results.shift() ?? null);

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.lines.filter((line) => line.includes("notification"))).toEqual([
      `a queued notification was not delivered: ${EXIT_WARNING}`,
      `a queued notification was not delivered: ${TIMEOUT_WARNING}`,
      "delivered 1 queued notification(s)",
      `a queued notification was not delivered: ${EXIT_WARNING}`,
    ]);
  });

  test("logs nothing when a delivery could not take the lock", async () => {
    const fake = fakeWatch([idle()], { waits: 2 });
    fake.setNotificationsDue(() => true);
    fake.setDeliver(() => null);

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.deliveries).toHaveLength(3);
    expect(fake.lines.some((line) => line.includes("notification"))).toBe(false);
  });
});

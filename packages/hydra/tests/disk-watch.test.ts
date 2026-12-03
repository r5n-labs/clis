import { afterEach, describe, expect, test } from "bun:test";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import type { Alert } from "../src/alerts/types";
import type { PruneResult } from "../src/prune";
import { createDiskWatch, createHostLink, DISK_WATCH_TIMING, type DiskReading } from "../src/supervisor";
import { budgetFor, CALM, type HostFixture, startFixture } from "./helpers/host";

const HOUR_MS = 60 * 60 * 1000;
const NOTHING: PruneResult = { failed: [], freedBytes: 0, images: [], logs: [] };
const fixtures: HostFixture[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.daemon.stop();
});
const tempRoot = tempDirectoryFactory("hydra-host-");

function watch(readings: (DiskReading | Error)[], result: PruneResult = NOTHING) {
  const clock = { at: 0 };
  const alerts: Alert[] = [];
  const lines: string[] = [];
  let prunes = 0;
  let next = 0;
  const disk = createDiskWatch({
    alert: (alert) => alerts.push(alert),
    clock: { now: () => clock.at, sleep: async () => undefined },
    log: (line) => lines.push(line),
    prune: async () => {
      prunes++;
      return result;
    },
    read: async () => {
      const reading = readings[Math.min(next++, readings.length - 1)] as DiskReading | Error;
      if (reading instanceof Error) throw reading;
      return reading;
    },
  });
  return { alerts, clock, disk, lines, prunes: () => prunes };
}

describe("createDiskWatch", () => {
  test("prunes at the first check and then once a day while free space is normal", async () => {
    const { alerts, clock, disk, lines, prunes } = watch([{ freeGiB: 400, state: "normal" }]);

    await disk.check();
    expect(prunes()).toBe(1);
    clock.at = DISK_WATCH_TIMING.dailyMs - 1;
    await disk.check();
    expect(prunes()).toBe(1);
    clock.at = DISK_WATCH_TIMING.dailyMs;
    await disk.check();
    expect(prunes()).toBe(2);
    expect(alerts).toEqual([]);
    expect(lines).toEqual([]);
  });

  test("prunes at once and alerts each time free space falls to a worse state, and hourly while it stays low", async () => {
    const { alerts, clock, disk, lines, prunes } = watch([
      { freeGiB: 400, state: "normal" },
      { freeGiB: 140, state: "warn" },
      { freeGiB: 135, state: "warn" },
      { freeGiB: 90, state: "low" },
      { freeGiB: 40, state: "critical" },
      { freeGiB: 40, state: "critical" },
      { freeGiB: 120, state: "warn" },
      { freeGiB: 300, state: "normal" },
    ]);

    await disk.check();
    clock.at = 1;
    await disk.check();
    expect(prunes()).toBe(2);
    clock.at = 2;
    await disk.check();
    expect(prunes()).toBe(2);
    clock.at = 3;
    await disk.check();
    clock.at = 4;
    await disk.check();
    expect(prunes()).toBe(4);
    clock.at = 4 + HOUR_MS;
    await disk.check();
    expect(prunes()).toBe(5);
    clock.at = 5 + HOUR_MS;
    await disk.check();
    await disk.check();
    expect(prunes()).toBe(5);

    expect(alerts).toEqual([
      {
        detail: "free disk space is warn (140 GiB): Hydra prunes the images and slot logs it no longer needs",
        reason: "disk-pressure",
      },
      {
        detail:
          "free disk space is low (90 GiB): no new macOS VM starts, and Linux and native guests get half the host's budget",
        reason: "disk-pressure",
      },
      {
        detail: "free disk space is critical (40 GiB): no new guest starts and running jobs finish",
        reason: "disk-pressure",
      },
    ]);
    expect(lines.slice(-2)).toEqual([
      "free disk space is warn (120 GiB): Hydra prunes the images and slot logs it no longer needs",
      "free disk space is normal (300 GiB): guests start as the host's budget allows",
    ]);
    expect(disk.reading()).toEqual({ freeGiB: 300, state: "normal" });
  });

  test("keeps its daily prune and logs once while the host's disk state cannot be read", async () => {
    const lost = new Error("Cannot reach the host daemon");
    const { alerts, clock, disk, lines, prunes } = watch([lost, lost, { freeGiB: 400, state: "normal" }]);

    await disk.check();
    clock.at = DISK_WATCH_TIMING.dailyMs;
    await disk.check();
    await disk.check();

    expect(prunes()).toBe(2);
    expect(alerts).toEqual([]);
    expect(lines).toEqual(["could not read the host's free disk space: Cannot reach the host daemon"]);
  });

  test("logs what a prune removed and each item it could not remove", async () => {
    const { disk, lines } = watch([{ freeGiB: 400, state: "normal" }], {
      failed: [{ detail: "in use", item: "localhost/hydra/runner-linux@sha256:1" }],
      freedBytes: 3 * 1024 * 1024,
      images: ["localhost/hydra/runner-linux@sha256:2"],
      logs: ["hydra-acme-linux-a1b2c3.log"],
    });

    await disk.check();

    expect(lines).toEqual([
      "pruned 1 image and 1 slot log, freeing 3.0 MB of logs",
      "could not prune localhost/hydra/runner-linux@sha256:1: in use",
    ]);
  });

  test("aborts a running prune and waits for it when stopped", async () => {
    const started = Promise.withResolvers<AbortSignal>();
    let finished = false;
    const disk = createDiskWatch({
      alert: () => undefined,
      clock: { now: () => 0, sleep: async () => undefined },
      log: () => undefined,
      prune: async (signal) => {
        started.resolve(signal);
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
        finished = true;
        return NOTHING;
      },
      read: async () => ({ freeGiB: 400, state: "normal" }),
    });

    disk.start();
    const signal = await started.promise;
    expect(signal.aborted).toBe(false);
    await disk.stop();

    expect(signal.aborted).toBe(true);
    expect(finished).toBe(true);
  });

  test("reads the disk state the host daemon reports to the fleet", async () => {
    const root = tempRoot();
    const fixture = await startFixture(budgetFor(root), { ...CALM, diskFreeGiB: 120 });
    fixtures.push(fixture);
    const link = createHostLink({ connect: () => fixture.connect("acme"), slots: () => [] });
    const alerts: Alert[] = [];
    let prunes = 0;
    const disk = createDiskWatch({
      alert: (alert) => alerts.push(alert),
      log: () => undefined,
      prune: async () => {
        prunes++;
        return NOTHING;
      },
      read: async () => {
        const status = await link.status();
        return { freeGiB: status.live.diskFreeGiB, state: status.disk };
      },
    });

    await disk.check();
    link.close();

    expect(disk.reading()).toEqual({ freeGiB: 120, state: "warn" });
    expect(alerts.map((alert) => alert.reason)).toEqual(["disk-pressure"]);
    expect(prunes).toBe(1);
  });
});

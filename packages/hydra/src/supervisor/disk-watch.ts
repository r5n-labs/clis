import type { Alert } from "../alerts/types";
import type { DiskState } from "../host/live";
import { type PruneResult, pruneSummary } from "../prune/apply";
import { type DemandClock, SYSTEM_DEMAND_CLOCK } from "./demand";

export type DiskReading = { freeGiB: number; state: DiskState };

export type DiskWatchTiming = { checkMs: number; dailyMs: number; repruneMs: number };

export type DiskWatchOptions = {
  alert(alert: Alert): void;
  clock?: DemandClock;
  log(line: string): void;
  prune(signal: AbortSignal): Promise<PruneResult>;
  read(): Promise<DiskReading>;
  timing?: Partial<DiskWatchTiming>;
};

export type DiskWatch = {
  check(): Promise<void>;
  reading(): DiskReading | undefined;
  start(): void;
  stop(): Promise<void>;
};

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 24 * 60;

export const DISK_WATCH_TIMING: DiskWatchTiming = {
  checkMs: MS_PER_MINUTE,
  dailyMs: MINUTES_PER_DAY * MS_PER_MINUTE,
  repruneMs: 60 * MS_PER_MINUTE,
};

const SEVERITY: Record<DiskState, number> = { critical: 3, low: 2, normal: 0, warn: 1 };

const EFFECT: Record<DiskState, string> = {
  critical: "no new guest starts and running jobs finish",
  low: "no new macOS VM starts, and Linux and native guests get half the host's budget",
  normal: "guests start as the host's budget allows",
  warn: "Hydra prunes the images and slot logs it no longer needs",
};

export function createDiskWatch(options: DiskWatchOptions): DiskWatch {
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const timing = { ...DISK_WATCH_TIMING, ...options.timing };
  let last: DiskReading | undefined;
  let readFailed = false;
  let prunedAt: number | undefined;
  let checking: Promise<void> | undefined;
  let controller = new AbortController();
  let loop: Promise<void> | undefined;

  const read = async (): Promise<{ reading?: DiskReading; worse: boolean }> => {
    try {
      const reading = await options.read();
      readFailed = false;
      const before = last?.state ?? "normal";
      last = reading;
      if (reading.state === before) return { reading, worse: false };
      const detail = `free disk space is ${reading.state} (${reading.freeGiB.toFixed(0)} GiB): ${EFFECT[reading.state]}`;
      options.log(detail);
      const worse = SEVERITY[reading.state] > SEVERITY[before];
      if (worse) options.alert({ detail, reason: "disk-pressure" });
      return { reading, worse };
    } catch (error) {
      if (!readFailed) options.log(`could not read the host's free disk space: ${message(error)}`);
      readFailed = true;
      return { worse: false };
    }
  };

  const due = (reading: DiskReading | undefined, worse: boolean): boolean => {
    if (prunedAt === undefined) return true;
    const since = clock.now() - prunedAt;
    if (since >= timing.dailyMs) return true;
    if (!reading || reading.state === "normal") return false;
    return worse || since >= timing.repruneMs;
  };

  const prune = async (): Promise<void> => {
    prunedAt = clock.now();
    try {
      const result = await options.prune(controller.signal);
      if (result.images.length + result.logs.length > 0) options.log(`pruned ${pruneSummary(result)}`);
      for (const failure of result.failed) options.log(`could not prune ${failure.item}: ${failure.detail}`);
    } catch (error) {
      options.log(`could not prune: ${message(error)}`);
    }
  };

  const check = (): Promise<void> => {
    checking ??= (async () => {
      const { reading, worse } = await read();
      if (due(reading, worse)) await prune();
    })().finally(() => {
      checking = undefined;
    });
    return checking;
  };

  return {
    check,
    reading: () => last,
    start(): void {
      if (loop) return;
      if (controller.signal.aborted) controller = new AbortController();
      const { signal } = controller;
      loop = (async () => {
        while (!signal.aborted) {
          await check();
          await clock.sleep(timing.checkMs, signal);
        }
      })();
    },
    async stop(): Promise<void> {
      controller.abort();
      await loop;
      await checking;
      loop = undefined;
    },
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

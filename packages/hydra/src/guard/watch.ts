import type { Alert } from "../alerts/types";
import type { PoolConfig } from "../config/pools";
import { GitHubApiError } from "../github/client";
import { type DemandClock, SYSTEM_DEMAND_CLOCK } from "../supervisor/demand";
import { type GuardFinding, guardFindings, type MintedRunners } from "./compare";
import type { GuardRecord } from "./record";
import type { GuardReader } from "./snapshot";

export type GuardWatchOptions = {
  alert(alert: Alert): void;
  clock?: DemandClock;
  intervalMs?: number;
  log(line: string): void;
  minted(): MintedRunners;
  pools: Readonly<Record<string, PoolConfig>>;
  reader: GuardReader;
  record(): GuardRecord | undefined;
  retryMs?: number;
};

export type GuardWatch = {
  held(pool: string): string | undefined;
  round(): Promise<void>;
  start(): void;
  stop(): Promise<void>;
};

export const GUARD_INTERVAL_MS = 5 * 60_000;
export const GUARD_RETRY_MS = 60_000;
export const GUARD_FAILURES_BEFORE_ALERT = 3;

const NOT_CHECKED = "the guard has not yet compared the pool with its record";

export function createGuardWatch(options: GuardWatchOptions): GuardWatch {
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const intervalMs = options.intervalMs ?? GUARD_INTERVAL_MS;
  const retryMs = options.retryMs ?? GUARD_RETRY_MS;
  const pools = Object.keys(options.pools);
  const held = new Map<string, string>();
  const reported = new Map<string, Set<string>>();
  let failures = 0;
  let checked = false;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;

  const hold = (pool: string, findings: readonly GuardFinding[]): void => {
    const detail = findings.map((finding) => finding.detail).join("; ");
    if (!held.has(pool)) options.log(`pool ${pool} takes no new jobs until the guard finds it as recorded: ${detail}`);
    held.set(pool, detail);
    const before = reported.get(pool) ?? new Set<string>();
    const now = new Set<string>();
    for (const finding of findings) {
      const key = `${finding.kind}\u0000${finding.detail}`;
      now.add(key);
      if (before.has(key)) continue;
      options.alert({
        detail: finding.detail,
        pool,
        reason: finding.kind === "foreign-runner" ? "foreign-runner" : "guard-drift",
      });
    }
    reported.set(pool, now);
  };

  const clear = (pool: string): void => {
    reported.delete(pool);
    if (!held.delete(pool)) return;
    options.log(`pool ${pool} takes jobs again: the guard finds it as recorded`);
  };

  const failed = (error: unknown): void => {
    failures++;
    const detail = error instanceof Error ? error.message : String(error);
    options.log(`the guard could not read the runner groups and policies (${failures} in a row): ${detail}`);
    if (failures !== GUARD_FAILURES_BEFORE_ALERT) return;
    options.alert({
      detail: `${failures} rounds in a row failed; the last: ${failure(error)}`,
      reason: "guard-failed",
    });
  };

  const unreadable = (error: unknown): void => {
    const detail = `the guard record cannot be read: ${error instanceof Error ? error.message : String(error)}`;
    for (const pool of pools) hold(pool, [{ detail, kind: "unrecorded" }]);
  };

  async function round(): Promise<void> {
    let record: GuardRecord | undefined;
    try {
      record = options.record();
    } catch (error) {
      unreadable(error);
      return;
    }
    let snapshots: Awaited<ReturnType<GuardReader["snapshots"]>>;
    try {
      snapshots = await options.reader.snapshots(options.pools);
    } catch (error) {
      failed(error);
      return;
    }
    failures = 0;
    const minted = options.minted();
    for (const [pool, config] of Object.entries(options.pools)) {
      const snapshot = snapshots[pool];
      if (!snapshot) continue;
      const findings = guardFindings({ baseline: record?.pools[pool], config, minted, snapshot });
      if (findings.length === 0) clear(pool);
      else hold(pool, findings);
    }
    checked = true;
  }

  async function run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      await clock.sleep(checked && failures === 0 ? intervalMs : retryMs, signal);
      if (signal.aborted) return;
      await round();
    }
  }

  return {
    held: (pool) => held.get(pool) ?? (checked ? undefined : NOT_CHECKED),
    round,
    start(): void {
      if (loop) return;
      controller = new AbortController();
      loop = run(controller.signal);
    },
    async stop(): Promise<void> {
      controller?.abort();
      await loop;
      controller = undefined;
      loop = undefined;
    },
  };
}

function failure(error: unknown): string {
  if (!(error instanceof GitHubApiError)) return "an unexpected error";
  return `${error.operation} ${error.status === undefined ? "got no response" : `returned ${error.status}`}`;
}

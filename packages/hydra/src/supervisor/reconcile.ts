import type { Alert, AlertReason } from "../alerts/types";
import type { NetworkPool } from "../drivers/apple-container/networks";
import type { DriverId, SlotDriver } from "../drivers/types";
import type { GitHubClient } from "../github/client";
import { type GitHubRunner, isOffline, listRunners } from "../github/runners";
import type { ScaleSetRecords } from "../pools/scale-sets";
import { describeGitHubTarget, type GitHubTarget } from "../providers/github-url";
import { type DemandClock, type RunnerRelease, SYSTEM_DEMAND_CLOCK } from "./demand";
import type { SlotLedger } from "./ledger";
import type { PoolRegistrations } from "./registrations";
import { awaitsDestroy, isTerminal, type SlotRecord, type SlotRunner } from "./slot-machine";
import { faultDetail } from "./slot-steps";

export type ReconcileTiming = { busyRetryMs: number; goneGapMs: number; refusedAlertMs: number; roundMs: number };

export type ReconcileOptions = {
  alert(alert: Alert): void;
  clock?: DemandClock;
  degrade(detail: string): void;
  drivers: Readonly<Record<string, SlotDriver>>;
  fleet: string;
  github: GitHubClient;
  ledger: SlotLedger;
  log(line: string): void;
  networks?: readonly Pick<NetworkPool, "status">[];
  records(): ScaleSetRecords;
  registrations: Readonly<Record<string, PoolRegistrations>>;
  retire(slot: string): void;
  timing?: Partial<ReconcileTiming>;
};

export type ReconcileRound = { failures: string[]; foreign: string[]; removed: string[]; retired: string[] };

export type Reconciler = {
  left(pool: string, runner: SlotRunner): void;
  retry(): Promise<void>;
  round(): Promise<ReconcileRound>;
  start(): void;
  stop(): Promise<void>;
};

type Category = "guest" | "network" | "runner" | "scale-set";

type Sighting = { category: Category; detail: string; reason: AlertReason; subject: string };

type Held = { alerted: boolean; failing: boolean; pool: string; runner: SlotRunner; since: number };

type Scope = { pools: string[]; target: GitHubTarget };

const MINUTE_MS = 60_000;

export const RECONCILE_TIMING: ReconcileTiming = {
  busyRetryMs: 30_000,
  goneGapMs: 3 * MINUTE_MS,
  refusedAlertMs: 15 * MINUTE_MS,
  roundMs: 5 * MINUTE_MS,
};
export const FAILED_ROUNDS_BEFORE_ALERT = 3;

const SLOT_ID = /^[a-z0-9]{6}$/;
const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu;

export function isSlotName(name: string, fleet: string, pool: string): boolean {
  const prefix = `hydra-${fleet}-${pool}-`;
  return name.startsWith(prefix) && SLOT_ID.test(name.slice(prefix.length));
}

export function hasEnded(slot: SlotRecord): boolean {
  return isTerminal(slot.phase) && !awaitsDestroy(slot);
}

export function recordedHosts(fleet: string, records: ScaleSetRecords): Set<string> {
  return new Set(
    Object.entries(records).flatMap(([pool, record]) => {
      const prefix = `${fleet}-${pool}-`;
      return record.name.startsWith(prefix) ? [record.name.slice(prefix.length)] : [];
    }),
  );
}

export function isHostScaleSet(name: string, fleet: string, hosts: ReadonlySet<string>): boolean {
  const prefix = `${fleet}-`;
  return (
    name.startsWith(prefix) &&
    [...hosts].some((host) => name.endsWith(`-${host}`) && name.length > prefix.length + host.length + 1)
  );
}

function printable(text: string): string {
  return text.replace(UNPRINTABLE, "?");
}

export function targetKey(target: GitHubTarget): string {
  return (target.kind === "repo" ? `repo:${target.owner}/${target.repo}` : `org:${target.org}`).toLowerCase();
}

export function createReconciler(options: ReconcileOptions): Reconciler {
  const { fleet, github, ledger, log, registrations } = options;
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const timing = { ...RECONCILE_TIMING, ...options.timing };
  const controller = new AbortController();
  const held = new Map<number, Held>();
  const missing = new Map<string, number>();
  const noted = new Map<string, number>();
  const reported = new Set<string>();
  let previous = new Map<string, Sighting>();
  let unknownBefore = new Set<number>();
  let failedRounds = 0;
  let loops: Promise<void>[] = [];

  const scopes = (): Scope[] => {
    const found = new Map<string, Scope>();
    for (const [pool, entry] of Object.entries(registrations)) {
      const key = targetKey(entry.target);
      const scope = found.get(key) ?? { pools: [], target: entry.target };
      scope.pools.push(pool);
      found.set(key, scope);
    }
    return [...found.values()];
  };

  const noteOnce = (note: string, id: number, line: string): void => {
    const key = `${note}:${id}`;
    if (noted.has(key)) return;
    noted.set(key, id);
    log(line);
  };

  const hold = (pool: string, runner: SlotRunner): void => {
    if (!held.has(runner.id)) held.set(runner.id, { alerted: false, failing: false, pool, runner, since: clock.now() });
  };

  async function round(): Promise<ReconcileRound> {
    const result: ReconcileRound = { failures: [], foreign: [], removed: [], retired: [] };
    const before = new Map(ledger.slots().map((slot) => [slot.name, slot]));
    const seen = new Map<string, Sighting>();
    const failed = new Set<Category>();
    const unknownNow = new Set<number>();

    const attempt = async <T>(category: Category, what: string, work: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await work();
      } catch (error) {
        failed.add(category);
        result.failures.push(`${what}: ${faultDetail(error)}`);
        return undefined;
      }
    };

    const removeLeft = async (pool: string, runner: SlotRunner): Promise<void> => {
      const entry = registrations[pool];
      if (!entry) return;
      const outcome = await attempt("runner", `remove the runner ${runner.name}`, () => entry.remove(runner));
      if (outcome === undefined) return;
      if (outcome === "busy") {
        hold(pool, runner);
        noteOnce("busy", runner.id, `GitHub reports the runner ${runner.name} busy; Hydra retries its removal`);
        return;
      }
      held.delete(runner.id);
      if (outcome === "gone") return;
      result.removed.push(runner.name);
      log(`removed the registration of runner ${runner.name} (id ${runner.id}), which its ended slot left behind`);
    };

    const registration = async (scope: Scope, runner: GitHubRunner): Promise<void> => {
      const reference = { id: runner.id, name: runner.name };
      const slot = before.get(runner.name);
      if (slot) {
        if (!scope.pools.includes(slot.pool) || !hasEnded(slot)) return;
        const entry = registrations[slot.pool];
        if (slot.runner?.id !== runner.id && entry?.kind === "scaleset") {
          const place = await attempt("runner", `read the runner ${runner.name}`, () => entry.locate(reference));
          if (place !== "here") return;
        }
        await removeLeft(slot.pool, reference);
        return;
      }
      const pool = scope.pools.find((candidate) => isSlotName(runner.name, fleet, candidate));
      if (!pool) {
        const line = `runner ${printable(runner.name)} (id ${runner.id}) carries no slot name of this fleet`;
        noteOnce("foreign", runner.id, `${line}; Hydra leaves it alone`);
        return;
      }
      if (ledger.get(runner.name)) return;
      const entry = registrations[pool];
      const unheld = `runner ${runner.name} (id ${runner.id}) carries a slot name of pool ${pool} that the ledger does not hold`;
      if (entry?.kind !== "scaleset" || !isOffline(runner) || runner.busy) {
        noteOnce("unheld", runner.id, `${unheld}; Hydra leaves it alone`);
        return;
      }
      unknownNow.add(runner.id);
      if (!unknownBefore.has(runner.id)) return;
      const place = await attempt("runner", `read the runner ${runner.name}`, () => entry.locate(reference));
      if (place === "elsewhere")
        noteOnce("elsewhere", runner.id, `${unheld} in another scale set; Hydra leaves it alone`);
      if (place === "here") await removeLeft(pool, reference);
    };

    const liveSlots = async (scope: Scope, listed: ReadonlySet<number>): Promise<void> => {
      for (const slot of ledger.slots()) {
        const entry = registrations[slot.pool];
        const runner = slot.runner;
        if (!entry || !runner || slot.phase !== "online" || !scope.pools.includes(slot.pool)) continue;
        if (listed.has(runner.id)) {
          missing.delete(slot.name);
          continue;
        }
        const place = await attempt("runner", `read the runner of ${slot.name}`, () => entry.locate(runner));
        if (place === undefined) continue;
        if (place !== "gone") {
          missing.delete(slot.name);
          continue;
        }
        const first = missing.get(slot.name);
        if (first === undefined) {
          missing.set(slot.name, clock.now());
          continue;
        }
        if (clock.now() - first < timing.goneGapMs || ledger.get(slot.name)?.phase !== "online") continue;
        missing.delete(slot.name);
        result.retired.push(slot.name);
        log(`the runner of ${slot.name} is gone from GitHub while it waits for a job; retiring the slot`);
        options.retire(slot.name);
      }
    };

    const scaleSets = async (): Promise<void> => {
      const records = await attempt("scale-set", "read the scale set records", async () => options.records());
      if (!records) return;
      const recorded = new Set(Object.values(records).map((record) => record.id));
      const hosts = recordedHosts(fleet, records);
      const groups = new Map<string, PoolRegistrations>();
      for (const [pool, record] of Object.entries(records)) {
        const entry = registrations[pool];
        if (entry?.kind === "scaleset") groups.set(`${targetKey(entry.target)}#${record.runnerGroupId}`, entry);
      }
      for (const entry of groups.values()) {
        const scope = describeGitHubTarget(entry.target);
        const listed = await attempt("scale-set", `list the scale sets of ${scope}`, () => entry.scaleSets());
        for (const scaleSet of listed ?? []) {
          if (recorded.has(scaleSet.id) || !isHostScaleSet(scaleSet.name, fleet, hosts)) continue;
          seen.set(`scale-set:${scaleSet.id}`, {
            category: "scale-set",
            detail: `scale set ${printable(scaleSet.name)} (id ${scaleSet.id}) carries this fleet's prefix and this host's id, but this home did not record it`,
            reason: "foreign-scale-set",
            subject: `scale set ${printable(scaleSet.name)}`,
          });
        }
      }
    };

    const guests = async (): Promise<void> => {
      const drivers = new Map<DriverId, SlotDriver>();
      for (const driver of Object.values(options.drivers)) drivers.set(driver.capabilities().id, driver);
      for (const [id, driver] of drivers) {
        const listed = await attempt("guest", `list the ${id} guests`, () => driver.list());
        for (const handle of listed ?? []) {
          const current = ledger.get(handle.name);
          const earlier = before.get(handle.name);
          if (current && !(earlier && hasEnded(earlier))) continue;
          seen.set(`guest:${handle.name}`, {
            category: "guest",
            detail: current
              ? `guest ${handle.name} exists, though its slot ended ${current.phase}`
              : `guest ${handle.name} carries this fleet's prefix, but the ledger holds no slot of that name`,
            reason: "foreign-guest",
            subject: `guest ${handle.name}`,
          });
        }
      }
    };

    const networks = async (): Promise<void> => {
      for (const pool of options.networks ?? []) {
        const status = await attempt("network", "read the guest networks", () => pool.status());
        for (const name of status?.unplanned ?? []) {
          seen.set(`network:${name}`, {
            category: "network",
            detail: `network ${printable(name)} carries this fleet's prefix, but lies outside its network range`,
            reason: "foreign-network",
            subject: `network ${printable(name)}`,
          });
        }
      }
    };

    const listedIds = new Set<number>();
    let listedAll = true;
    for (const scope of scopes()) {
      const what = `list the runners of ${describeGitHubTarget(scope.target)}`;
      const listed = await attempt("runner", what, () => listRunners(github, scope.target));
      if (!listed) {
        listedAll = false;
        continue;
      }
      for (const runner of listed) listedIds.add(runner.id);
      for (const runner of listed) await registration(scope, runner);
      await liveSlots(scope, new Set(listed.map((runner) => runner.id)));
    }
    await scaleSets();
    await guests();
    await networks();

    for (const name of missing.keys()) if (ledger.get(name)?.phase !== "online") missing.delete(name);
    unknownBefore = unknownNow;
    if (listedAll) for (const [key, id] of noted) if (!listedIds.has(id)) noted.delete(key);
    settle(seen, failed, result);
    count(result.failures);
    return result;
  }

  function settle(seen: ReadonlyMap<string, Sighting>, failed: ReadonlySet<Category>, result: ReconcileRound): void {
    for (const [key, sighting] of seen) {
      if (!previous.has(key) || reported.has(key)) continue;
      reported.add(key);
      result.foreign.push(sighting.detail);
      log(`${sighting.detail}; Hydra leaves it alone, and no pool takes new jobs`);
      options.alert({ detail: sighting.detail, reason: sighting.reason });
      options.degrade(`found ${sighting.subject}, which Hydra did not create`);
    }
    const carried = [...previous].filter(([, sighting]) => failed.has(sighting.category));
    previous = new Map([...carried, ...seen]);
    for (const key of reported) if (!previous.has(key)) reported.delete(key);
  }

  function count(failures: readonly string[]): void {
    for (const failure of failures) log(`reconcile could not ${failure}`);
    failedRounds = failures.length > 0 ? failedRounds + 1 : 0;
    if (failedRounds !== FAILED_ROUNDS_BEFORE_ALERT) return;
    const more = failures.length > 1 ? ` and ${failures.length - 1} more` : "";
    options.alert({ detail: `could not ${failures[0]}${more}`, reason: "reconcile-failed" });
  }

  async function retry(): Promise<void> {
    for (const [id, entry] of [...held]) {
      const pool = registrations[entry.pool];
      if (!pool) {
        held.delete(id);
        continue;
      }
      let outcome: RunnerRelease;
      try {
        outcome = await pool.remove(entry.runner);
      } catch (error) {
        if (!entry.failing) log(`could not remove the runner ${entry.runner.name}: ${faultDetail(error)}`);
        entry.failing = true;
        continue;
      }
      entry.failing = false;
      if (outcome !== "busy") {
        held.delete(id);
        if (outcome === "removed") log(`removed the registration of runner ${entry.runner.name} (id ${id})`);
        continue;
      }
      if (entry.alerted || clock.now() - entry.since < timing.refusedAlertMs) continue;
      entry.alerted = true;
      options.alert({
        detail: `GitHub still reports the runner ${entry.runner.name} (id ${id}) busy after its guest was destroyed, so its registration stays`,
        pool: entry.pool,
        reason: "registration-refused",
        slot: entry.runner.name,
      });
    }
  }

  const loop = async (everyMs: number, work: () => Promise<unknown>): Promise<void> => {
    while (!controller.signal.aborted) {
      await work().catch((error: unknown) => log(`reconcile stopped on an error: ${faultDetail(error)}`));
      await clock.sleep(everyMs, controller.signal);
    }
  };

  return {
    left: hold,
    retry,
    round,
    start(): void {
      if (loops.length > 0 || controller.signal.aborted) return;
      loops = [loop(timing.roundMs, round), loop(timing.busyRetryMs, retry)];
    },
    async stop(): Promise<void> {
      controller.abort();
      await Promise.allSettled(loops);
    },
  };
}

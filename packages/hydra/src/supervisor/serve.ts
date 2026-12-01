import { randomBytes } from "node:crypto";
import type { Alert } from "../alerts/types";
import type { PoolConfig } from "../config/pools";
import type { DriverId, SlotDriver, SlotSpec } from "../drivers/types";
import type { ReportReply } from "../host/protocol";
import {
  type DemandClock,
  type DemandSource,
  type DemandState,
  type DemandStatus,
  liveSlots,
  SYSTEM_DEMAND_CLOCK,
} from "./demand";
import type { HostLink } from "./host-link";
import type { HostOffers } from "./host-offers";
import type { SlotLedger } from "./ledger";
import { awaitsDestroy, holdsLease, isTerminal, type SlotRecord, type SlotRunner } from "./slot-machine";
import {
  faultDetail,
  leaseRequest,
  runSlotSteps,
  SLOT_TIMING,
  type SlotControl,
  type SlotEnd,
  type SlotTiming,
} from "./slot-steps";

export type SupervisorTiming = SlotTiming & { healthMs: number; stopMs: number; tickMs: number };

export type PoolHealth = "degraded" | "drained" | "serving" | "unavailable";

export type PoolStatus = { demand?: DemandStatus; detail?: string; health: PoolHealth; live: number; pool: string };

export type SupervisorStatus = { host: "connected" | "disconnected"; pools: PoolStatus[]; slots: number };

export type SupervisorOptions = {
  alert(alert: Alert): void;
  clock?: DemandClock;
  drivers: Readonly<Record<string, SlotDriver>>;
  fleet: string;
  held?(pool: string): string | undefined;
  host: HostLink;
  ledger: SlotLedger;
  log(line: string): void;
  logsDir?: string;
  offers?: HostOffers;
  pools: Readonly<Record<string, PoolConfig>>;
  protectedNames?: readonly string[];
  runnerLeft?(pool: string, runner: SlotRunner): void;
  sources: Readonly<Record<string, DemandSource>>;
  spec(pool: string, name: string): SlotSpec;
  timing?: Partial<SupervisorTiming>;
  unavailable?: Readonly<Record<string, string>>;
};

export type Supervisor = {
  degrade(detail: string): void;
  reported(reply: ReportReply): void;
  retire(slot: string): void;
  settle(): Promise<void>;
  status(): SupervisorStatus;
  stop(): Promise<void>;
  tick(): void;
};

export const SUPERVISOR_TIMING: SupervisorTiming = { ...SLOT_TIMING, healthMs: 60_000, stopMs: 10_000, tickMs: 5_000 };
export const QUARANTINES_BEFORE_DEGRADED = 3;

const SLOT_ID_BYTES = 4;
const SLOT_ID_LENGTH = 6;
const BASE36 = 36;
const BEFORE_HOST: readonly SlotRecord["phase"][] = ["requested", "waiting"];
const IDLE: readonly SlotRecord["phase"][] = ["online"];
const UNKNOWN_DEMAND: readonly DemandState[] = ["idle", "connecting", "conflict", "retrying"];

export function slotRequests(ledger: SlotLedger, pools: Readonly<Record<string, PoolConfig>>) {
  return ledger.slots().flatMap((slot) => {
    const config = pools[slot.pool];
    return config && holdsLease(slot) ? [leaseRequest(slot.pool, config, slot.name)] : [];
  });
}

export async function startSupervisor(options: SupervisorOptions): Promise<Supervisor> {
  const { host, ledger, log } = options;
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const timing = { ...SUPERVISOR_TIMING, ...options.timing };
  const controller = new AbortController();
  const tasks = new Map<string, { control: SlotControl; done: Promise<void> }>();
  const unavailable = new Map<string, string>(Object.entries(options.unavailable ?? {}));
  const degraded = new Map<string, string>();
  const driversDown = new Map<DriverId, string>();
  const streaks = new Map<string, number>();
  const unreleased = new Set<string>();
  const inherited = new Set(
    ledger
      .slots()
      .filter((slot) => !isTerminal(slot.phase) || awaitsDestroy(slot))
      .map((slot) => slot.name),
  );
  const prefix = `hydra-${options.fleet}`;
  let stopped = false;

  const markUnavailable = (pool: string, detail: string): void => {
    if (unavailable.has(pool)) return;
    unavailable.set(pool, detail);
    log(`pool ${pool} takes no new jobs: ${detail}`);
    options.alert({ detail, pool, reason: "pool-unavailable" });
  };

  const ended = (record: SlotRecord, end: SlotEnd): void => {
    log(`slot ${record.name} of pool ${record.pool} ended ${end}`);
    if (end === "job-done") streaks.set(record.pool, 0);
    if ((end !== "quarantined" && end !== "undestroyed") || inherited.has(record.name)) return;
    const streak = (streaks.get(record.pool) ?? 0) + 1;
    streaks.set(record.pool, streak);
    if (streak < QUARANTINES_BEFORE_DEGRADED || degraded.has(record.pool)) return;
    const detail = `${streak} slots in a row were quarantined, the last one ${record.name}`;
    degraded.set(record.pool, detail);
    log(`pool ${record.pool} is degraded: ${detail}`);
    options.alert({ detail, pool: record.pool, reason: "pool-degraded" });
  };

  const driverOf = (pool: string): SlotDriver | undefined => {
    const driver = options.drivers[pool];
    return driver && !driversDown.has(driver.capabilities().id) ? driver : undefined;
  };

  const stepOptions = {
    alert: options.alert,
    clock,
    driver: (pool: string) => options.drivers[pool],
    ended,
    fleetPrefix: prefix,
    host,
    leaseChanged: () => {
      options.offers?.refresh().catch(() => undefined);
    },
    ledger,
    log,
    logsDir: options.logsDir,
    pools: options.pools,
    protectedNames: options.protectedNames ?? [],
    released: (slot: string, done: boolean) => {
      if (done) unreleased.delete(slot);
      else unreleased.add(slot);
    },
    runnerLeft: options.runnerLeft,
    signal: controller.signal,
    source: (pool: string) => options.sources[pool],
    spec: options.spec,
    timing,
    unavailable: markUnavailable,
  };

  const spawn = (name: string): void => {
    if (tasks.has(name) || stopped) return;
    const control: SlotControl = { retire: false, withdraw: false };
    const done = runSlotSteps(stepOptions, name, control)
      .catch((error: unknown) => log(`slot ${name} stopped on an error: ${faultDetail(error)}`))
      .finally(() => tasks.delete(name));
    tasks.set(name, { control, done });
  };

  const newSlotName = (pool: string): string => {
    for (;;) {
      const id = BigInt(`0x${randomBytes(SLOT_ID_BYTES).toString("hex")}`)
        .toString(BASE36)
        .padStart(SLOT_ID_LENGTH, "0")
        .slice(-SLOT_ID_LENGTH);
      const name = `${prefix}-${pool}-${id}`;
      if (!ledger.get(name)) return name;
    }
  };

  const servable = (pool: string): boolean =>
    !unavailable.has(pool) && !degraded.has(pool) && driverOf(pool) !== undefined && options.held?.(pool) === undefined;

  const withdraw = (slots: readonly SlotRecord[], count: number, retireIdle: boolean): void => {
    const newest = (phases: readonly SlotRecord["phase"][]) =>
      slots
        .filter((slot) => phases.includes(slot.phase) && !tasks.get(slot.name)?.control.withdraw)
        .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
    const waiting = newest(BEFORE_HOST).slice(0, count);
    for (const slot of waiting) {
      const task = tasks.get(slot.name);
      if (!task) continue;
      task.control.withdraw = true;
      host.release(slot.name).catch(() => undefined);
    }
    if (!retireIdle) return;
    for (const slot of newest(IDLE).slice(0, count - waiting.length)) {
      const task = tasks.get(slot.name);
      if (task) task.control.retire = true;
    }
  };

  const balance = (pool: string): void => {
    const live = liveSlots(ledger.slots(), pool);
    const source = options.sources[pool];
    const serving = source !== undefined && servable(pool);
    if (serving && UNKNOWN_DEMAND.includes(source.status().state)) return;
    const wanted = serving ? source.desired() : 0;
    const leaving = live.filter((slot) => tasks.get(slot.name)?.control.withdraw).length;
    if (wanted < live.length) {
      const retireIdle = serving || options.held?.(pool) !== undefined;
      if (wanted < live.length - leaving) withdraw(live, live.length - leaving - wanted, retireIdle);
      return;
    }
    const driver = options.drivers[pool];
    if (!driver) return;
    for (let index = live.length; index < wanted; index++) {
      const name = newSlotName(pool);
      ledger.request({ driver: driver.capabilities().id, name, pool });
      log(`requested slot ${name} for pool ${pool}`);
      spawn(name);
    }
  };

  const tick = (): void => {
    if (stopped) return;
    try {
      for (const pool of Object.keys(options.pools)) balance(pool);
      for (const slot of ledger.slots()) {
        if (!isTerminal(slot.phase) || awaitsDestroy(slot)) spawn(slot.name);
      }
    } catch (error) {
      log(`could not balance the pools: ${faultDetail(error)}`);
    }
    for (const slot of unreleased) {
      host.release(slot).then(
        () => unreleased.delete(slot),
        () => undefined,
      );
    }
  };

  const reported = (reply: ReportReply): void => {
    for (const slot of reply.unlisted) {
      const record = ledger.get(slot);
      if (!record || (isTerminal(record.phase) && !awaitsDestroy(record))) unreleased.add(slot);
    }
    if (reply.adopted.length > 0) log(`the host daemon adopted the leases of ${reply.adopted.join(", ")}`);
  };

  const checkHealth = async (): Promise<void> => {
    const drivers = new Map(Object.values(options.drivers).map((driver) => [driver.capabilities().id, driver]));
    for (const [id, driver] of drivers) {
      const errors = await driver
        .health()
        .then((health) =>
          health.findings.filter((finding) => finding.level === "error").map((finding) => finding.detail),
        )
        .catch((error: unknown) => [faultDetail(error)]);
      const down = driversDown.get(id);
      if (errors.length === 0) {
        if (down !== undefined) log(`driver ${id} is available again`);
        driversDown.delete(id);
        continue;
      }
      if (down !== undefined) continue;
      const detail = errors.join("; ");
      driversDown.set(id, detail);
      log(`driver ${id} is unavailable, so its pools take no new jobs: ${detail}`);
      options.alert({ detail: `${id}: ${detail}`, reason: "driver-unavailable" });
    }
  };

  const loop = async (everyMs: number, work: () => void | Promise<void>): Promise<void> => {
    while (!controller.signal.aborted) {
      await work();
      await clock.sleep(everyMs, controller.signal);
    }
  };

  for (const [pool, source] of Object.entries(options.sources)) {
    try {
      await source.start();
    } catch (error) {
      markUnavailable(pool, faultDetail(error));
    }
  }
  await checkHealth();
  options.offers?.start();
  const loops = [loop(timing.tickMs, tick), loop(timing.healthMs, checkHealth)];
  log(`serving ${Object.keys(options.pools).length} pools of fleet ${options.fleet}`);

  return {
    degrade(detail: string): void {
      for (const pool of Object.keys(options.pools)) {
        if (degraded.has(pool)) continue;
        degraded.set(pool, detail);
        log(`pool ${pool} is degraded: ${detail}`);
      }
    },

    reported,

    retire(slot: string): void {
      const task = tasks.get(slot);
      if (task) task.control.retire = true;
    },

    async settle(): Promise<void> {
      while (tasks.size > 0) await Promise.allSettled([...tasks.values()].map((task) => task.done));
    },

    status(): SupervisorStatus {
      const slots = ledger.slots();
      const pools = Object.keys(options.pools).map((pool): PoolStatus => {
        const detail = unavailable.get(pool) ?? degraded.get(pool) ?? options.held?.(pool) ?? driverDownDetail(pool);
        const health = poolHealth(pool);
        const demand = options.sources[pool]?.status();
        return {
          ...(demand ? { demand } : {}),
          ...(detail ? { detail } : {}),
          health,
          live: liveSlots(slots, pool).length,
          pool,
        };
      });
      return { host: host.connected() ? "connected" : "disconnected", pools, slots: tasks.size };
    },

    async stop(): Promise<void> {
      if (stopped) return;
      stopped = true;
      controller.abort();
      await Promise.all(Object.values(options.sources).map((source) => source.stop().catch(() => undefined)));
      await options.offers?.stop();
      host.close();
      const running = Promise.allSettled([...loops, ...[...tasks.values()].map((task) => task.done)]);
      await Promise.race([running, Bun.sleep(timing.stopMs)]);
    },

    tick,
  };

  function poolHealth(pool: string): PoolHealth {
    if (degraded.has(pool)) return "degraded";
    if (options.held?.(pool) !== undefined) return "drained";
    return servable(pool) ? "serving" : "unavailable";
  }

  function driverDownDetail(pool: string): string | undefined {
    const id = options.drivers[pool]?.capabilities().id;
    return id === undefined ? "no driver" : driversDown.get(id);
  }
}

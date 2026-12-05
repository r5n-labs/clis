import { closeSync, constants, fchmodSync, mkdirSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import type { Alert } from "../alerts/types";
import type { PoolConfig } from "../config/pools";
import { guardedDestroy } from "../drivers/argv";
import { BudgetUnavailableError } from "../drivers/budget";
import { stripControl } from "../drivers/shared";
import type { SlotDriver, SlotSpec, SlotState } from "../drivers/types";
import { HostClientError } from "../host/client";
import { DEFAULT_POOL_PRIORITY, poolClass } from "../host/fit";
import type { LeaseRequest } from "../host/leases";
import type { DemandClock, DemandSource } from "./demand";
import type { HostLink } from "./host-link";
import type { SlotLedger } from "./ledger";
import { MAX_DETAIL_LENGTH } from "./ledger-schema";
import { looksLikeSecret } from "./secret-shape";
import {
  awaitsDestroy,
  DEFAULT_MAX_JOB_MINUTES,
  deadline,
  isTerminal,
  type SlotRecord,
  type SlotRunner,
} from "./slot-machine";

export type SlotTiming = { pollMs: number; retryMs: number; undestroyedRetryMs: number };

export type SlotControl = { retire: boolean; withdraw: boolean };

export type SlotEnd = "job-done" | "quarantined" | "undestroyed" | "verified" | "withdrawn";

export type SlotStepsOptions = {
  alert(alert: Alert): void;
  clock: DemandClock;
  driver(pool: string): SlotDriver | undefined;
  ended(record: SlotRecord, end: SlotEnd): void;
  fleetPrefix: string;
  host: HostLink;
  leaseChanged(): void;
  ledger: SlotLedger;
  log(line: string): void;
  logsDir?: string;
  pools: Readonly<Record<string, PoolConfig>>;
  protectedNames: readonly string[];
  released(slot: string, done: boolean): void;
  runnerLeft?(pool: string, runner: SlotRunner): void;
  signal: AbortSignal;
  source(pool: string): DemandSource | undefined;
  spec(pool: string, name: string): SlotSpec;
  timing: SlotTiming;
  unavailable(pool: string, detail: string): void;
};

export const SLOT_TIMING: SlotTiming = { pollMs: 5_000, retryMs: 10_000, undestroyedRetryMs: 15 * 60_000 };

export const LOG_LIMIT_BYTES = 5 * 1024 * 1024;
export const RUNNER_OUTDATED_EXIT_CODE = 7;

const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]+/gu;
const SECRET_DETAIL = "the error text was withheld because it looks like it holds a secret";
const RETRY_CODES: ReadonlySet<string> = new Set([
  "busy",
  "closed",
  "conflict",
  "timeout",
  "unavailable",
  "unreachable",
]);

export function leaseRequest(pool: string, config: PoolConfig, slot: string): LeaseRequest {
  const { cpus, diskGiB, memoryMiB } = config.resources;
  return {
    class: poolClass(config),
    cpus,
    diskGiB,
    memoryMiB,
    pool,
    priority: config.priority ?? DEFAULT_POOL_PRIORITY,
    slot,
  };
}

export function faultDetail(error: unknown): string {
  const text = errorMessage(error).replace(CONTROL_CHARACTERS, " ").trim();
  if (looksLikeSecret(text)) return SECRET_DETAIL;
  const bounded = text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH - 1)}…` : text;
  return bounded || "an unknown error";
}

export function runSlotSteps(options: SlotStepsOptions, name: string, control: SlotControl): Promise<void> {
  const { clock, host, ledger, log, signal, timing } = options;
  const sleep = (ms: number) => clock.sleep(ms, signal);
  const record = (event: Parameters<SlotLedger["record"]>[1]): SlotRecord => ledger.record(name, event);
  const configOf = (slot: SlotRecord): PoolConfig | undefined => options.pools[slot.pool];

  async function admit(slot: SlotRecord): Promise<void> {
    const config = configOf(slot);
    if (control.withdraw || !config) {
      record({ kind: "drain" });
      return;
    }
    try {
      const lease = await host.lease(leaseRequest(slot.pool, config, name));
      record({ kind: "lease-granted", lease: lease.grantedAt });
      options.leaseChanged();
      if (control.withdraw) record({ kind: "drain" });
    } catch (error) {
      if (signal.aborted) return;
      const code = error instanceof HostClientError ? error.code : "failed";
      if (code === "withdrawn") {
        record({ kind: "drain" });
        return;
      }
      if (slot.phase === "requested") record({ kind: "lease-refused" });
      if (RETRY_CODES.has(code)) {
        await sleep(timing.retryMs);
        return;
      }
      record({ kind: "drain" });
      options.unavailable(slot.pool, `the host daemon refused its guests: ${faultDetail(error)}`);
    }
  }

  async function prepare(slot: SlotRecord, driver: SlotDriver): Promise<void> {
    if (control.withdraw) {
      record({ kind: "drain" });
      return;
    }
    record({ kind: "prepare" });
    try {
      await driver.create(options.spec(slot.pool, name));
      await driver.start(slot);
    } catch (error) {
      if (error instanceof BudgetUnavailableError) {
        log(`slot ${name} returns its lease: ${faultDetail(error)}`);
        record({ kind: "budget-unavailable" });
        return;
      }
      record({ detail: faultDetail(error), kind: "failed" });
      return;
    }
    record({ kind: "ready" });
  }

  async function register(slot: SlotRecord, driver: SlotDriver): Promise<void> {
    if (overdue(slot)) {
      record({ kind: "timed-out" });
      return;
    }
    const source = options.source(slot.pool);
    if (!source) {
      record({ detail: "the pool has no demand source to mint its runner", kind: "failed" });
      return;
    }
    const state = await readState(driver, slot);
    if (!state) {
      await sleep(timing.pollMs);
      return;
    }
    if (state.kind !== "running") {
      record({ detail: `the guest was ${state.kind} before its runner was handed over`, kind: "failed" });
      return;
    }
    let jit: Awaited<ReturnType<DemandSource["mint"]>>["jit"];
    try {
      const minted = await source.mint(name);
      jit = minted.jit;
      record({ kind: "minted", runnerId: minted.runner.id, runnerName: minted.runner.name });
    } catch (error) {
      if (signal.aborted) return;
      record({ detail: faultDetail(error), kind: "failed" });
      return;
    }
    try {
      await driver.runJit(slot, jit);
    } catch (error) {
      record({ detail: faultDetail(error), kind: "failed" });
    }
  }

  async function retire(slot: SlotRecord): Promise<boolean> {
    control.retire = false;
    const source = options.source(slot.pool);
    if (!source || !slot.runner) return false;
    const outcome = await source.release(slot.runner).catch(() => "busy" as const);
    if (outcome === "busy") return false;
    record({ kind: "drain" });
    return true;
  }

  async function watch(slot: SlotRecord, driver: SlotDriver): Promise<void> {
    if (control.retire && slot.phase === "online" && (await retire(slot))) return;
    const state = await readState(driver, slot);
    if (state) step(slot, state);
    const current = ledger.get(name);
    if (current && current.phase === slot.phase && overdue(current)) {
      record({ kind: "timed-out" });
      return;
    }
    if (current?.phase === slot.phase) await sleep(timing.pollMs);
  }

  function step(slot: SlotRecord, state: SlotState): void {
    switch (state.kind) {
      case "runner-alive":
        if (state.busy && slot.phase !== "busy") record({ kind: "job-started" });
        else if (!state.busy && slot.phase === "registering") record({ kind: "online" });
        return;
      case "exited":
        record({ code: state.code, kind: "exited" });
        if (state.code === RUNNER_OUTDATED_EXIT_CODE) {
          options.alert({
            detail: `the runner of ${name} exited asking for a newer version`,
            pool: slot.pool,
            reason: "runner-update-required",
            slot: name,
          });
        }
        return;
      case "gone":
        record({ detail: "the guest disappeared", kind: "failed" });
        return;
      case "preparing":
      case "running":
        return;
    }
  }

  function overdue(slot: SlotRecord): boolean {
    const at = deadline(slot, configOf(slot)?.maxJobMinutes ?? DEFAULT_MAX_JOB_MINUTES);
    return at !== undefined && clock.now() >= at;
  }

  async function readState(driver: SlotDriver, slot: SlotRecord): Promise<SlotState | undefined> {
    try {
      return await driver.state(slot);
    } catch (error) {
      log(`could not read the state of ${name}: ${faultDetail(error)}`);
      return undefined;
    }
  }

  async function collect(slot: SlotRecord, driver: SlotDriver): Promise<void> {
    const config = configOf(slot);
    if (options.logsDir && config && !config.secretBearing) {
      try {
        let text = "";
        for await (const chunk of driver.logs(slot, { bytes: LOG_LIMIT_BYTES })) {
          text = `${text}${chunk.text}`.slice(-LOG_LIMIT_BYTES);
        }
        if (text) writeLog(options.logsDir, name, text);
      } catch (error) {
        log(`could not copy the runner log of ${name}: ${faultDetail(error)}`);
      }
    }
    record({ kind: "collected" });
  }

  async function destroy(slot: SlotRecord, driver: SlotDriver): Promise<void> {
    try {
      await guardedDestroy(driver, slot, {
        fleetPrefix: options.fleetPrefix,
        protectedNames: options.protectedNames,
        recorded: async (handle) => ledger.destroyable(handle),
      });
      const proof = await driver.verifyGone(slot);
      if (proof.leftovers.length > 0) throw new Error(`the guest left ${proof.leftovers.join(", ")} behind`);
    } catch (error) {
      const detail = faultDetail(error);
      options.alert({ detail, pool: slot.pool, reason: "slot-undestroyed", slot: name });
      if (slot.phase === "destroying") options.ended(record({ detail, kind: "failed" }), "undestroyed");
      await sleep(timing.undestroyedRetryMs);
      return;
    }
    await releaseRunner(slot);
    const ended = record({ kind: "verified" });
    await releaseLease();
    if (slot.phase !== "destroying") {
      log(`slot ${name} is gone at last; its lease is returned`);
      return;
    }
    if (ended.phase === "quarantined") {
      options.alert({ detail: ended.fault?.detail, pool: slot.pool, reason: "slot-quarantined", slot: name });
    }
    options.ended(ended, endOf(ended));
  }

  async function releaseRunner(slot: SlotRecord): Promise<void> {
    const source = options.source(slot.pool);
    const runner = slot.runner;
    if (!runner || !source) return;
    try {
      const outcome = await source.release(runner);
      if (outcome !== "busy") return;
      log(`GitHub still shows the runner of ${name} as busy; reconcile removes it later`);
    } catch (error) {
      log(`could not remove the runner registration of ${name}: ${faultDetail(error)}`);
    }
    options.runnerLeft?.(slot.pool, runner);
  }

  async function releaseLease(): Promise<void> {
    try {
      await host.release(name);
      options.released(name, true);
    } catch (error) {
      log(`could not return the lease of ${name}: ${faultDetail(error)}`);
      options.released(name, false);
    }
    options.leaseChanged();
  }

  async function withdrawn(slot: SlotRecord): Promise<void> {
    if (slot.lease !== undefined) await releaseLease();
    options.ended(slot, "withdrawn");
  }

  async function advance(slot: SlotRecord): Promise<void> {
    const driver = options.driver(slot.pool);
    if (slot.phase === "requested" || slot.phase === "waiting") return admit(slot);
    if (!driver) {
      log(`slot ${name} of pool ${slot.pool} waits: its driver is not available`);
      await sleep(timing.retryMs);
      return;
    }
    switch (slot.phase) {
      case "admitted":
        return prepare(slot, driver);
      case "preparing":
        record({ kind: "drain" });
        return;
      case "registering":
        return slot.runner ? watch(slot, driver) : register(slot, driver);
      case "online":
      case "busy":
        return watch(slot, driver);
      case "finishing":
        return collect(slot, driver);
      default:
        return destroy(slot, driver);
    }
  }

  return (async () => {
    while (!signal.aborted) {
      const slot = ledger.get(name);
      if (!slot || (isTerminal(slot.phase) && !awaitsDestroy(slot))) {
        if (slot?.phase === "withdrawn") await withdrawn(slot);
        return;
      }
      await advance(slot);
    }
  })();
}

function endOf(record: SlotRecord): SlotEnd {
  if (record.phase === "quarantined") return "quarantined";
  return record.teardown === "job-done" ? "job-done" : "verified";
}

function writeLog(directory: string, slot: string, text: string): void {
  mkdirSync(directory, { mode: PRIVATE_DIR, recursive: true });
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
  const descriptor = openSync(join(directory, `${slot}.log`), flags, PRIVATE_FILE);
  try {
    fchmodSync(descriptor, PRIVATE_FILE);
    writeSync(descriptor, stripControl(text));
  } finally {
    closeSync(descriptor);
  }
}

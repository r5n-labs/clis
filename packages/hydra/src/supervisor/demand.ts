import type { Alert } from "../alerts/types";
import type { DemandSource as DemandKind } from "../config/pools";
import type { StdinSecret } from "../drivers/secret";
import { MAX_CAPACITY } from "../github/scaleset/session";
import type { SlotPhase, SlotRecord, SlotRunner } from "./slot-machine";

export type MintedRunner = { jit: StdinSecret; runner: SlotRunner };

export type RunnerRelease = "busy" | "gone" | "removed";

export type DemandState =
  | "idle"
  | "connecting"
  | "conflict"
  | "listening"
  | "polling"
  | "retrying"
  | "degraded"
  | "stopped";

export type DemandStatus = { demand: number; detail?: string; kind: DemandKind; pool: string; state: DemandState };

export type DemandSource = {
  desired(): number;
  readonly kind: DemandKind;
  mint(slot: string): Promise<MintedRunner>;
  readonly pool: string;
  release(runner: SlotRunner): Promise<RunnerRelease>;
  start(): Promise<void>;
  status(): DemandStatus;
  stop(): Promise<void>;
};

export type DemandHooks = { alert?: (alert: Alert) => void; onDemand?: (signal: AbortSignal) => Promise<void> };

export type DemandClock = { now(): number; sleep(ms: number, signal: AbortSignal): Promise<void> };

export type DemandProblem =
  | "labels-changed"
  | "not-started"
  | "runner-exists"
  | "runner-group-changed"
  | "runner-group-missing"
  | "runner-group-visibility"
  | "scale-set-missing";

export const LIVE_PHASES: readonly SlotPhase[] = [
  "requested",
  "waiting",
  "admitted",
  "preparing",
  "registering",
  "online",
  "busy",
];

export const SYSTEM_DEMAND_CLOCK: DemandClock = { now: () => Date.now(), sleep: abortableSleep };

export class DemandError extends Error {
  readonly _tag = "DemandError";

  constructor(
    readonly pool: string,
    readonly operation: string,
    readonly problem: DemandProblem,
    detail: string,
  ) {
    super(`${operation} for pool ${pool} failed: ${detail}`);
    this.name = "DemandError";
  }
}

export function liveSlots(slots: readonly SlotRecord[], pool: string): SlotRecord[] {
  return slots.filter((slot) => slot.pool === pool && LIVE_PHASES.includes(slot.phase));
}

export function busySlots(slots: readonly SlotRecord[], pool: string): number {
  return slots.filter((slot) => slot.pool === pool && slot.phase === "busy").length;
}

export function missingSlots(source: Pick<DemandSource, "desired" | "pool">, slots: readonly SlotRecord[]): number {
  return Math.max(0, source.desired() - liveSlots(slots, source.pool).length);
}

export function advertisedCapacity(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(MAX_CAPACITY, Math.floor(value))) : 0;
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

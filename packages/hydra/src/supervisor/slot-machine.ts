import type { SlotHandle } from "../drivers/types";

export const SLOT_PHASES = [
  "requested",
  "waiting",
  "admitted",
  "preparing",
  "registering",
  "online",
  "busy",
  "finishing",
  "destroying",
  "verified",
  "withdrawn",
  "quarantined",
] as const;

export type SlotPhase = (typeof SLOT_PHASES)[number];

export const SLOT_EVENT_KINDS = [
  "lease-granted",
  "lease-refused",
  "prepare",
  "ready",
  "minted",
  "online",
  "job-started",
  "exited",
  "collected",
  "drain",
  "budget-unavailable",
  "failed",
  "canary-failed",
  "timed-out",
  "verified",
] as const;

export type SlotEventKind = (typeof SLOT_EVENT_KINDS)[number];

export type SlotEvent =
  | { kind: "lease-granted"; lease: string }
  | { kind: "minted"; runnerId: number; runnerName: string }
  | { code: number; kind: "exited" }
  | { detail: string; kind: "failed" | "canary-failed" }
  | { kind: Exclude<SlotEventKind, "lease-granted" | "minted" | "exited" | "failed" | "canary-failed"> };

export type FaultKind = "canary" | "error" | "timeout";

export type SlotFault = { detail?: string; kind: FaultKind; phase: SlotPhase };

export type TeardownCause = "budget-unavailable" | "drained" | "fault" | "job-done" | "not-online";

export type SlotRunner = { id: number; name: string };

export type SlotRecord = SlotHandle & {
  exitCode?: number;
  fault?: SlotFault;
  lease?: string;
  phase: SlotPhase;
  requestedAt: string;
  runner?: SlotRunner;
  since: string;
  teardown?: TeardownCause;
  undestroyed?: boolean;
};

export const DEFAULT_MAX_JOB_MINUTES = 120;

const MINUTE_MS = 60_000;

const WATCHDOG_MINUTES: Partial<Record<SlotPhase, number>> = {
  destroying: 5,
  finishing: 5,
  preparing: 10,
  registering: 2,
};

const TERMINAL_PHASES: readonly SlotPhase[] = ["verified", "withdrawn", "quarantined"];
const LEASED_PHASES: readonly SlotPhase[] = [
  "admitted",
  "preparing",
  "registering",
  "online",
  "busy",
  "finishing",
  "destroying",
];
const BEFORE_HOST: readonly SlotPhase[] = ["requested", "waiting", "admitted"];
const RUNNER_EVENTS: readonly SlotEventKind[] = ["online", "job-started", "exited", "canary-failed"];

const ACCEPTED_IN: Record<SlotEventKind, readonly SlotPhase[]> = {
  "budget-unavailable": ["preparing"],
  "canary-failed": ["registering", "online", "busy"],
  collected: ["finishing"],
  drain: ["requested", "waiting", "admitted", "preparing", "registering", "online"],
  exited: ["registering", "online", "busy"],
  failed: ["preparing", "registering", "online", "busy", "finishing", "destroying"],
  "job-started": ["registering", "online"],
  "lease-granted": ["requested", "waiting"],
  "lease-refused": ["requested"],
  minted: ["registering"],
  online: ["registering"],
  prepare: ["admitted"],
  ready: ["preparing"],
  "timed-out": ["preparing", "registering", "busy", "finishing", "destroying"],
  verified: ["destroying", "quarantined"],
};

export class SlotTransitionError extends Error {
  readonly _tag = "SlotTransitionError";

  constructor(
    readonly slot: string,
    readonly phase: SlotPhase,
    readonly event: SlotEventKind,
  ) {
    super(`Slot ${slot} cannot take "${event}" while ${phase}`);
    this.name = "SlotTransitionError";
  }
}

export function requestedSlot(slot: SlotHandle, at: string): SlotRecord {
  return { driver: slot.driver, name: slot.name, phase: "requested", pool: slot.pool, requestedAt: at, since: at };
}

export function accepts(record: SlotRecord, kind: SlotEventKind): boolean {
  if (!ACCEPTED_IN[kind].includes(record.phase)) return false;
  if (kind === "minted") return record.runner === undefined;
  if (RUNNER_EVENTS.includes(kind)) return record.runner !== undefined;
  if (kind === "verified" && record.phase === "quarantined") return record.undestroyed === true;
  return true;
}

export function transition(record: SlotRecord, event: SlotEvent, at: string): SlotRecord {
  if (!accepts(record, event.kind)) throw new SlotTransitionError(record.name, record.phase, event.kind);
  const enter = (phase: SlotPhase, changes: Partial<SlotRecord> = {}): SlotRecord => ({
    ...record,
    ...changes,
    phase,
    since: at,
  });

  switch (event.kind) {
    case "lease-granted":
      return enter("admitted", { lease: event.lease });
    case "lease-refused":
      return enter("waiting");
    case "prepare":
      return enter("preparing");
    case "ready":
      return enter("registering");
    case "minted":
      return { ...record, runner: { id: event.runnerId, name: event.runnerName } };
    case "online":
      return enter("online");
    case "job-started":
      return enter("busy");
    case "exited":
      return enter("finishing", { exitCode: event.code });
    case "collected":
      return enter("destroying", { teardown: "job-done" });
    case "drain":
      return BEFORE_HOST.includes(record.phase) ? enter("withdrawn") : enter("destroying", { teardown: "drained" });
    case "budget-unavailable":
      return enter("destroying", { teardown: "budget-unavailable" });
    case "failed":
      return faulted(record, { detail: event.detail, kind: "error", phase: record.phase }, at);
    case "canary-failed":
      return faulted(record, { detail: event.detail, kind: "canary", phase: record.phase }, at);
    case "timed-out":
      return record.phase === "registering"
        ? enter("destroying", { teardown: "not-online" })
        : faulted(record, { kind: "timeout", phase: record.phase }, at);
    case "verified":
      if (record.phase === "quarantined") return { ...record, undestroyed: false };
      return record.fault ? enter("quarantined", { undestroyed: false }) : enter("verified");
  }
}

export function isTerminal(phase: SlotPhase): boolean {
  return TERMINAL_PHASES.includes(phase);
}

export function holdsLease(record: SlotRecord): boolean {
  return LEASED_PHASES.includes(record.phase) || awaitsDestroy(record);
}

export function awaitsDestroy(record: SlotRecord): boolean {
  return record.phase === "destroying" || (record.phase === "quarantined" && record.undestroyed === true);
}

export function deadline(record: SlotRecord, maxJobMinutes = DEFAULT_MAX_JOB_MINUTES): number | undefined {
  const minutes = record.phase === "busy" ? maxJobMinutes : WATCHDOG_MINUTES[record.phase];
  return minutes === undefined ? undefined : Date.parse(record.since) + minutes * MINUTE_MS;
}

function faulted(record: SlotRecord, fault: SlotFault, at: string): SlotRecord {
  if (record.phase === "destroying") {
    return { ...record, fault: record.fault ?? fault, phase: "quarantined", since: at, undestroyed: true };
  }
  return { ...record, fault, phase: "destroying", since: at, teardown: "fault" };
}

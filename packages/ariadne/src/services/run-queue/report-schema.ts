import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  readStringList,
  ValidationError,
} from "../../domain/validate";
import { type LedgerTotals, NO_TOTALS } from "../run-ledger/totals";
import type { UsageTokens } from "../run-ledger/usage";
import { type PersonAction, readAction } from "./lease-schema";

export const REPORT_VERSION = 1;
export const REPORT_STATES = ["running", "finished", "interrupted", "failed"] as const;
export const TASK_OUTCOMES = [
  "integrated",
  "waiting",
  "blocked",
  "unavailable",
  "integration",
  "leftover",
  "skipped",
  "running",
] as const;
export const RECOVERED_KINDS = [
  "lock",
  "creating-removed",
  "agent-stopped",
  "pid-reused",
  "agent-gone",
  "turn-settled",
  "turn-recorded",
  "committed",
  "rebase-aborted",
  "cleaned-up",
  "adopted",
  "restarted",
] as const;

export type ReportState = (typeof REPORT_STATES)[number];
export type TaskOutcome = (typeof TASK_OUTCOMES)[number];
export type RecoveredKind = (typeof RECOVERED_KINDS)[number];
export type WorkerEntry = { log: string; result: string; exitCode: number | null };
export type ReportTask = LedgerTotals & {
  id: string;
  outcome: TaskOutcome;
  stage: string | null;
  reason: string | null;
  worktree: string | null;
  branch: string | null;
  commit: string | null;
  changed: boolean;
  design: string | null;
  action: PersonAction | null;
  worker: WorkerEntry | null;
};
export type WaitingTask = { id: string; dependsOn: string[] };
export type DraftTask = { id: string; worktree: string | null };
export type Recovered = { id: string | null; kind: RecoveredKind; detail: string };
export type Kept = { worktree: string; reason: string };
export type RunQueueReport = {
  version: typeof REPORT_VERSION;
  run: string;
  state: ReportState;
  root: string;
  branch: string;
  tip: string | null;
  diverged: boolean;
  startedAt: string;
  endedAt: string | null;
  reason: string | null;
  warnings: string[];
  tasks: ReportTask[];
  waitingOn: WaitingTask[];
  drafts: DraftTask[];
  notOnBranch: string[];
  recovered: Recovered[];
  kept: Kept[];
  workers: number;
};

const REPORT_KEYS = [
  "version",
  "run",
  "state",
  "root",
  "branch",
  "tip",
  "diverged",
  "startedAt",
  "endedAt",
  "reason",
  "warnings",
  "tasks",
  "waitingOn",
  "drafts",
  "notOnBranch",
  "recovered",
  "kept",
  "workers",
];
const TASK_KEYS = [
  "id",
  "outcome",
  "stage",
  "reason",
  "worktree",
  "branch",
  "commit",
  "changed",
  "design",
  "action",
  "log",
  "turnCount",
  "durationMs",
  "tokens",
  "costUsd",
  "usageTurns",
  "tail",
  "interruptedLog",
  "worker",
];
const TOKEN_KEYS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"];
const WORKER_KEYS = ["log", "result", "exitCode"];
const IN_PROCESS = 1;

export function readReport(value: unknown): RunQueueReport {
  const raw = readObject(value, "report", REPORT_KEYS);
  const version = readPositiveInteger(raw.version, "version");
  if (version !== REPORT_VERSION) throw new ValidationError(`version ${version} is not supported`);
  return {
    branch: readString(raw.branch, "branch"),
    diverged: readBoolean(raw.diverged, "diverged"),
    drafts: readList(raw.drafts, "drafts", readDraft),
    endedAt: readNullableString(raw.endedAt, "endedAt"),
    kept: readList(raw.kept, "kept", readKept),
    notOnBranch: readStringList(raw.notOnBranch, "notOnBranch"),
    reason: readNullableString(raw.reason, "reason"),
    recovered: readList(raw.recovered, "recovered", readRecovered),
    root: readString(raw.root, "root"),
    run: readString(raw.run, "run"),
    startedAt: readString(raw.startedAt, "startedAt"),
    state: readEnum(REPORT_STATES, raw.state, "state"),
    tasks: readList(raw.tasks, "tasks", readTask),
    tip: readNullableString(raw.tip, "tip"),
    version: REPORT_VERSION,
    waitingOn: readList(raw.waitingOn, "waitingOn", readWaiting),
    warnings: readStringList(raw.warnings, "warnings"),
    workers: optional(raw.workers, IN_PROCESS, (value) => readPositiveInteger(value, "workers")),
  };
}

function readTask(value: unknown, path: string): ReportTask {
  const raw = readObject(value, path, TASK_KEYS);
  const at = (key: string): string => childPath(path, key);
  return {
    action: raw.action === null ? null : readAction(raw.action, at("action")),
    branch: readNullableString(raw.branch, at("branch")),
    changed: readBoolean(raw.changed, at("changed")),
    commit: readNullableString(raw.commit, at("commit")),
    costUsd: optional(raw.costUsd, NO_TOTALS.costUsd, (value) => nullable(value, at("costUsd"), readAmount)),
    design: readNullableString(raw.design, at("design")),
    durationMs: optional(raw.durationMs, NO_TOTALS.durationMs, (value) =>
      readNonNegativeInteger(value, at("durationMs")),
    ),
    id: readString(raw.id, at("id")),
    interruptedLog: optional(raw.interruptedLog, NO_TOTALS.interruptedLog, (value) =>
      readNullableString(value, at("interruptedLog")),
    ),
    log: readNullableString(raw.log, at("log")),
    outcome: readEnum(TASK_OUTCOMES, raw.outcome, at("outcome")),
    reason: readNullableString(raw.reason, at("reason")),
    stage: readNullableString(raw.stage, at("stage")),
    tail: optional(raw.tail, NO_TOTALS.tail, (value) => readNullableString(value, at("tail"))),
    tokens: optional(raw.tokens, NO_TOTALS.tokens, (value) => nullable(value, at("tokens"), readTokens)),
    turnCount: optional(raw.turnCount, NO_TOTALS.turnCount, (value) => readNonNegativeInteger(value, at("turnCount"))),
    usageTurns: optional(raw.usageTurns, NO_TOTALS.usageTurns, (value) =>
      readNonNegativeInteger(value, at("usageTurns")),
    ),
    worker: optional(raw.worker, null, (value) => nullable(value, at("worker"), readWorker)),
    worktree: readNullableString(raw.worktree, at("worktree")),
  };
}

function readWorker(value: unknown, path: string): WorkerEntry {
  const raw = readObject(value, path, WORKER_KEYS);
  return {
    exitCode: nullable(raw.exitCode, childPath(path, "exitCode"), readExitCode),
    log: readString(raw.log, childPath(path, "log")),
    result: readString(raw.result, childPath(path, "result")),
  };
}

function readExitCode(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new ValidationError(`${path} must be an integer`);
  return value;
}

function readTokens(value: unknown, path: string): UsageTokens {
  const raw = readObject(value, path, TOKEN_KEYS);
  const field = (key: string): number | null => nullable(raw[key], childPath(path, key), readNonNegativeInteger);
  return {
    cacheRead: field("cacheRead"),
    cacheWrite: field("cacheWrite"),
    input: field("input"),
    output: field("output"),
    reasoning: field("reasoning"),
  };
}

function nullable<T>(value: unknown, path: string, read: (value: unknown, path: string) => T): T | null {
  return value === null ? null : read(value, path);
}

function optional<T>(value: unknown, fallback: T, read: (value: unknown) => T): T {
  return value === undefined ? fallback : read(value);
}

function readAmount(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${path} must be a non-negative number`);
  }
  return value;
}

function readWaiting(value: unknown, path: string): WaitingTask {
  const raw = readObject(value, path, ["id", "dependsOn"]);
  return { dependsOn: readStringList(raw.dependsOn, childPath(path, "dependsOn")), id: readString(raw.id, path) };
}

function readDraft(value: unknown, path: string): DraftTask {
  const raw = readObject(value, path, ["id", "worktree"]);
  return { id: readString(raw.id, childPath(path, "id")), worktree: readNullableString(raw.worktree, path) };
}

function readRecovered(value: unknown, path: string): Recovered {
  const raw = readObject(value, path, ["id", "kind", "detail"]);
  return {
    detail: readString(raw.detail, childPath(path, "detail")),
    id: readNullableString(raw.id, childPath(path, "id")),
    kind: readEnum(RECOVERED_KINDS, raw.kind, childPath(path, "kind")),
  };
}

function readKept(value: unknown, path: string): Kept {
  const raw = readObject(value, path, ["worktree", "reason"]);
  return {
    reason: readString(raw.reason, childPath(path, "reason")),
    worktree: readString(raw.worktree, childPath(path, "worktree")),
  };
}

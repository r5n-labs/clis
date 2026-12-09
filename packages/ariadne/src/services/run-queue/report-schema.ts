import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  readStringList,
  ValidationError,
} from "../../domain/validate";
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
  "committed",
  "rebase-aborted",
  "cleaned-up",
] as const;

export type ReportState = (typeof REPORT_STATES)[number];
export type TaskOutcome = (typeof TASK_OUTCOMES)[number];
export type RecoveredKind = (typeof RECOVERED_KINDS)[number];
export type ReportTask = {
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
  log: string | null;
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
];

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
    design: readNullableString(raw.design, at("design")),
    id: readString(raw.id, at("id")),
    log: readNullableString(raw.log, at("log")),
    outcome: readEnum(TASK_OUTCOMES, raw.outcome, at("outcome")),
    reason: readNullableString(raw.reason, at("reason")),
    stage: readNullableString(raw.stage, at("stage")),
    worktree: readNullableString(raw.worktree, at("worktree")),
  };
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

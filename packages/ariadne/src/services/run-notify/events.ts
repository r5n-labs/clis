import {
  childPath,
  readEnum,
  readMap,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
} from "../../domain/validate";
import { readAction } from "../run-queue/lease-schema";
import {
  REPORT_STATES,
  type ReportState,
  type ReportTask,
  type RunQueueReport,
  TASK_OUTCOMES,
  type TaskOutcome,
} from "../run-queue/report-schema";

export const NOTIFY_EVENT_VERSION = 1;
export const ANNOUNCED_OUTCOMES: readonly TaskOutcome[] = [
  "waiting",
  "blocked",
  "integration",
  "leftover",
  "unavailable",
  "integrated",
  "skipped",
];

export type NotifyTask = Pick<ReportTask, "id" | "outcome" | "stage" | "reason" | "action" | "worktree" | "design">;
export type NotifySummary = { state: ReportState; reason: string | null; outcomes: Record<TaskOutcome, number> };
export type NotifyEvent = {
  version: typeof NOTIFY_EVENT_VERSION;
  kind: "task" | "run";
  run: string;
  root: string;
  branch: string;
  task: NotifyTask | null;
  summary: NotifySummary | null;
};

const EVENT_KINDS = ["task", "run"] as const;
const EVENT_KEYS = ["version", "kind", "run", "root", "branch", "task", "summary"];
const TASK_KEYS = ["id", "outcome", "stage", "reason", "action", "worktree", "design"];
const SUMMARY_KEYS = ["state", "reason", "outcomes"];

export function announced(outcome: TaskOutcome): boolean {
  return ANNOUNCED_OUTCOMES.includes(outcome);
}

export function taskEvent(report: RunQueueReport, entry: ReportTask): NotifyEvent {
  const { action, design, id, outcome, reason, stage, worktree } = entry;
  return {
    ...eventBase(report, "task"),
    summary: null,
    task: { action, design, id, outcome, reason, stage, worktree },
  };
}

export function runEvent(report: RunQueueReport): NotifyEvent {
  const outcomes = Object.fromEntries(TASK_OUTCOMES.map((outcome) => [outcome, 0])) as Record<TaskOutcome, number>;
  for (const task of report.tasks) outcomes[task.outcome] += 1;
  return { ...eventBase(report, "run"), summary: { outcomes, reason: report.reason, state: report.state }, task: null };
}

export function readNotifyEvent(value: unknown, path: string): NotifyEvent {
  const raw = readObject(value, path, EVENT_KEYS);
  const at = (key: string): string => childPath(path, key);
  const version = readPositiveInteger(raw.version, at("version"));
  if (version !== NOTIFY_EVENT_VERSION) throw new ValidationError(`${at("version")} ${version} is not supported`);
  const kind = readEnum(EVENT_KINDS, raw.kind, at("kind"));
  const task = raw.task === null ? null : readTask(raw.task, at("task"));
  const summary = raw.summary === null ? null : readSummary(raw.summary, at("summary"));
  if ((kind === "task") !== (task !== null) || (kind === "run") !== (summary !== null)) {
    throw new ValidationError(`${path} must carry a task for a task event and a summary for a run event`);
  }
  return {
    branch: readString(raw.branch, at("branch")),
    kind,
    root: readString(raw.root, at("root")),
    run: readString(raw.run, at("run")),
    summary,
    task,
    version: NOTIFY_EVENT_VERSION,
  };
}

function readTask(value: unknown, path: string): NotifyTask {
  const raw = readObject(value, path, TASK_KEYS);
  const at = (key: string): string => childPath(path, key);
  return {
    action: raw.action === null ? null : readAction(raw.action, at("action")),
    design: readNullableString(raw.design, at("design")),
    id: readString(raw.id, at("id")),
    outcome: readEnum(TASK_OUTCOMES, raw.outcome, at("outcome")),
    reason: readNullableString(raw.reason, at("reason")),
    stage: readNullableString(raw.stage, at("stage")),
    worktree: readNullableString(raw.worktree, at("worktree")),
  };
}

function readSummary(value: unknown, path: string): NotifySummary {
  const raw = readObject(value, path, SUMMARY_KEYS);
  const at = (key: string): string => childPath(path, key);
  const counted = readMap(raw.outcomes, at("outcomes"), (count, countPath, key) => {
    readEnum(TASK_OUTCOMES, key, countPath);
    return readNonNegativeInteger(count, countPath);
  });
  const outcomes = Object.fromEntries(counted) as Record<TaskOutcome, number>;
  const missing = TASK_OUTCOMES.find((outcome) => !Object.hasOwn(outcomes, outcome));
  if (missing !== undefined) throw new ValidationError(`${at("outcomes")} has no count for ${missing}`);
  return {
    outcomes,
    reason: readNullableString(raw.reason, at("reason")),
    state: readEnum(REPORT_STATES, raw.state, at("state")),
  };
}

function eventBase(report: RunQueueReport, kind: NotifyEvent["kind"]) {
  return { branch: report.branch, kind, root: report.root, run: report.run, version: NOTIFY_EVENT_VERSION } as const;
}

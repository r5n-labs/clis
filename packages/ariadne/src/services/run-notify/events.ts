import { readFileSync } from "node:fs";
import { compareTimestampIds } from "../ledger-files";
import { type RunPaths, reportPath } from "../run-queue/paths";
import { parseReportText, reportRuns } from "../run-queue/report";
import {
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

export function earlierOutcomes(paths: RunPaths, run: string): Map<string, TaskOutcome> {
  const earlier = reportRuns(paths.reports)
    .filter((id) => compareTimestampIds(id, run) < 0)
    .at(-1);
  if (earlier === undefined) return new Map();
  const path = reportPath(paths, earlier);
  try {
    const report = parseReportText(readFileSync(path, "utf8"), path);
    return new Map(report.tasks.map((task) => [task.id, task.outcome]));
  } catch {
    return new Map();
  }
}

function eventBase(report: RunQueueReport, kind: NotifyEvent["kind"]) {
  return { branch: report.branch, kind, root: report.root, run: report.run, version: NOTIFY_EVENT_VERSION } as const;
}

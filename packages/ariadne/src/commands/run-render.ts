import { totalsLines } from "../services/run-ledger/totals";
import type { RunReport } from "../services/run-loop";
import { tasksWaitingForPeople } from "../services/run-queue/report";
import type { ReportTask, RunQueueReport } from "../services/run-queue/report-schema";
import type { WatchResult } from "../services/run-watch/loop";

export type RenderedQueue = { report: RunQueueReport; ahead: boolean };

export function renderRun(report: RunReport): string {
  const turns = report.turns.map(
    (turn, index) =>
      `turn ${index + 1}: stage ${turn.stage}, ${turn.agent}${turn.model === null ? "" : ` (${turn.model})`} ${
        turn.timedOut ? "timed out" : `exit ${turn.agentExitCode}`
      }, ${turn.outcome}${failingText(turn.failing)}`,
  );
  const settles = report.settles.map(
    (settle) => `gates of stage ${settle.stage} without a turn: ${settle.outcome}${failingText(settle.failing)}`,
  );
  const reason = report.reason === null ? "" : `: ${report.reason}`;
  return [...turns, ...settles, `Task "${report.task}" is ${report.outcome}${reason}`].join("\n");
}

export function renderQueue(report: RunQueueReport, ahead: boolean): string {
  const waiting = tasksWaitingForPeople(report);
  const lead =
    waiting.length === 0
      ? []
      : [
          `${waiting.length} task(s) wait for a person: cd into the task worktree, then approve with the command shown under each task.`,
        ];
  const tip = report.tip === null ? "" : ` at ${report.tip}`;
  const lines = [
    `Run ${report.run} is ${report.state} on ${report.branch}${tip}`,
    ...(report.reason === null ? [] : [report.reason]),
    ...report.warnings.map((warning) => `Warning: ${warning}`),
    ...lead,
    ...report.tasks.flatMap(taskLines),
    ...report.waitingOn.map(({ dependsOn, id }) => `${id} waits for ${dependsOn.join(", ")} to be done`),
    ...report.drafts.map(({ id, worktree }) =>
      worktree === null
        ? `${id} is a draft on ${report.branch}; run 'ari task ${id} --ready' and commit it to queue it`
        : `${id} is a draft in ${worktree}; ari never runs drafts`,
    ),
    ...report.notOnBranch.map(
      (id) =>
        `${id} is ready here but not on ${report.branch}: commit .ari/tasks/${id}.md and .ari/tasks/${id}.json, after merging ${report.branch} into your branch if it holds work you have not merged`,
    ),
    ...report.kept.map(({ reason, worktree }) => `Kept ${worktree}: ${reason}`),
    ...report.recovered.map(({ detail, id, kind }) => `Recovered ${kind}${id === null ? "" : ` (${id})`}: ${detail}`),
    ...(ahead ? [`Merge ${report.branch} into your branch when you want its work; ari never pushes.`] : []),
  ];
  return lines.join("\n");
}

export function renderWatch(result: WatchResult): string {
  const { passes, reason } = result.watch;
  const head = `The watch ended after ${passes.length} reported pass(es): ${reason}`;
  return result.report === null ? head : [head, renderQueue(result.report, false)].join("\n");
}

function taskLines(task: ReportTask): string[] {
  const stage = task.stage === null ? "" : ` at ${task.stage}`;
  const reason = task.reason === null ? "" : `: ${task.reason}`;
  const action = task.action === null ? [] : [`  In ${task.action.cwd}: ${task.action.command}`];
  const design = task.design === null ? [] : [`  Design: ${task.design}`];
  return [`${task.id}: ${task.outcome}${stage}${reason}`, ...totalsLines(task), ...action, ...design];
}

function failingText(failing: readonly string[]): string {
  return failing.length === 0 ? "" : ` (${failing.join(", ")})`;
}

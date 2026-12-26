import { color, Exit, errorMessage } from "@r5n/cli-core";
import type { TaskStatus } from "../domain/types";
import { escapeHidden } from "../domain/visible-text";
import { kindOf, rootOf } from "../services/approvals/choices";
import { type InboxItem, type InboxKind, isComplete } from "../services/approvals/items";
import type { Decided, Outcome, Recorded } from "./approve-confirm";
import { recordedText } from "./approve-screen";
import { subjectOf } from "./approve-sections";

export type InboxDocument = { command: string | null; items: InboxItem[] };
export type ReportedError = { _tag: string; hint: string | null; message: string };
export type ReportedDecision = {
  by: string | null;
  code: string | null;
  error: ReportedError | null;
  kind: InboxKind;
  knowledgeId: string | null;
  outcome: Outcome["status"];
  snapshot: string | null;
  stage: string | null;
  status: TaskStatus | null;
  task: string | null;
  worktree: string;
};
export type DecisionReport = { decisions: ReportedDecision[] };

type RecordedDetails = Pick<ReportedDecision, "by" | "knowledgeId" | "snapshot" | "status">;

const NOTHING_WAITS = "Nothing waits for a person";
const NO_CODE = "--------";
const ITEM_INDENT = "  ";
const LINE_INDENT = "      ";
const FURTHER_LINE = `\n${LINE_INDENT}    `;
const CROSS = "✗";
const UNREACHED = "-";
const PLAIN_ERROR_TAG = "Error";
const SEVERAL = 2;
const STAYS_DONE = "The task stays done, and 'ari verify --base <ref>' re-runs its accepted checks and invariants";
const RUN_ANSWER = "Not a decision: the answer to the run's own question is a task note";
const NO_DETAILS: RecordedDetails = { by: null, knowledgeId: null, snapshot: null, status: null };
const NEEDS_TEXT: Record<NonNullable<InboxItem["needs"]>, (task: string) => string> = {
  answer: (task) =>
    `needs an answer: 'ari approve' asks for it at a terminal, or an agent files one with 'ari propose ${task} --answer <text>'`,
  reason: (task) =>
    `needs a reason: 'ari approve' asks for it at a terminal, or an agent files one with 'ari propose ${task} --contract --reason <text>'`,
};

export function renderInbox({ command, items }: InboxDocument): string {
  if (items.length === 0) return `${NOTHING_WAITS}.`;
  const complete = items.filter(({ command: own }) => own !== null).length;
  const every = command === null || complete < SEVERAL ? [] : [`Record all ${complete} with: ${command}`];
  return [`${heading(items)}:`, ...items.flatMap(itemLines), ...every].join("\n");
}

export function renderRefused(items: readonly InboxItem[]): string {
  return [`${refusedCount(items.length)}:`, ...items.flatMap(itemLines)].join("\n");
}

export function decisionReport(decided: readonly Decided[]): DecisionReport {
  return {
    decisions: decided.map(({ choice, outcome }) => ({
      ...(outcome.status === "recorded" ? recordedDetails(outcome.recorded) : NO_DETAILS),
      code: choice.code,
      error: outcome.status === "failed" ? reportedError(outcome.error) : null,
      kind: kindOf(choice),
      outcome: outcome.status,
      stage: choice.subject === "task" ? choice.stage : null,
      task: choice.subject === "task" ? choice.decision.id : null,
      worktree: rootOf(choice),
    })),
  };
}

export function renderDecided(decided: readonly Decided[]): string {
  return decided.map(decidedText).join("\n");
}

export function doneText(recorded: Recorded, subject: readonly string[] = []): string {
  switch (recorded.kind) {
    case "stage":
      return recordedText(`Stage ${recorded.stage ?? "unknown"} approved as ${recorded.by}`, [
        ...subject,
        ...(recorded.snapshot === null ? [] : [`Snapshot ${recorded.snapshot} saved`]),
      ]);
    case "answer":
      return recordedText("Answer recorded; the task is active again", [
        ...subject,
        recorded.knowledgeId === null ? RUN_ANSWER : `Saved as the decision ${recorded.knowledgeId}`,
      ]);
    case "contract":
      return recordedText("Contract accepted", [
        ...subject,
        ...(recorded.record.status === "done" ? [STAYS_DONE] : []),
      ]);
    case "config":
      return recordedText("Commands trusted", subject);
  }
}

function decidedText({ choice, outcome }: Decided): string {
  const subject = subjectOf(choice);
  switch (outcome.status) {
    case "recorded":
      return doneText(outcome.recorded, [choice.subject === "trust" ? choice.status.root : choice.decision.id]);
    case "failed": {
      const { hint, message } = reportedError(outcome.error);
      const details = [message, ...(hint === null ? [] : [hint])].map((line) => `${ITEM_INDENT}${visible(line)}`);
      return [`${color.red(CROSS)} Not recorded: ${subject}`, ...details].join("\n");
    }
    case "not-reached":
      return `${UNREACHED} Not recorded, because the one before it failed: ${subject}`;
  }
}

function recordedDetails(recorded: Recorded): RecordedDetails {
  switch (recorded.kind) {
    case "stage":
      return { ...NO_DETAILS, by: recorded.by, snapshot: recorded.snapshot, status: recorded.record.status };
    case "answer":
      return { ...NO_DETAILS, knowledgeId: recorded.knowledgeId, status: recorded.record.status };
    case "contract":
      return { ...NO_DETAILS, status: recorded.record.status };
    case "config":
      return NO_DETAILS;
  }
}

function reportedError(error: unknown): ReportedError {
  if (error instanceof Exit) return { _tag: error._tag, hint: error.hint ?? null, message: error.message };
  return { _tag: PLAIN_ERROR_TAG, hint: null, message: errorMessage(error) };
}

function heading(items: readonly InboxItem[]): string {
  const open = items.filter((item) => item.acceptable).length;
  const refused = items.length - open;
  const waiting = open === 0 ? NOTHING_WAITS : waitingCount(open);
  return refused === 0 ? waiting : `${waiting}${open === 0 ? ";" : ","} ${refusedCount(refused)}`;
}

function waitingCount(count: number): string {
  return count === 1 ? "1 decision waits for a person" : `${count} decisions wait for a person`;
}

function refusedCount(count: number): string {
  return count === 1 ? "1 cannot be decided as it is" : `${count} cannot be decided as they are`;
}

function itemLines(item: InboxItem): string[] {
  const stage = item.stage === null ? "" : ` at stage ${item.stage}`;
  const head = `${ITEM_INDENT}${item.code ?? NO_CODE} ${item.kind} ${item.task ?? "commands"}${stage} in ${item.worktree}`;
  return [
    visible(head),
    ...item.lines.map((line) => `${LINE_INDENT}${visible(line)}`),
    ...actionLines(item).map((line) => `${LINE_INDENT}${line}`),
  ];
}

function actionLines(item: InboxItem): string[] {
  if (item.reason !== null) return [`refused: ${visible(item.reason)}`];
  if (item.command !== null) return [`record it with: ${item.command}`];
  return isComplete(item) || item.needs === null ? [] : [NEEDS_TEXT[item.needs](item.task ?? "")];
}

function visible(text: string): string {
  return escapeHidden(text).replaceAll("\n", FURTHER_LINE);
}

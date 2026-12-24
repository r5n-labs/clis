import { escapeHidden } from "../../domain/visible-text";
import type { SleepPreview, SleepReport } from "../../services/sleep";
import type { AppliedProposal, ProposalPreview } from "../../services/sleep-apply";
import type { MergeCluster } from "../../services/sleep-candidates";
import type { EntryChange } from "../../services/sleep-changes";
import type { SleepDue } from "../../services/sleep-due";
import type { UndoPreview, UndoReport } from "../../services/sleep-undo";

export type DueResult = { due: SleepDue; sleep: SleepReport | SleepPreview | null };

const NONE = "none";
const DRY_RUN_NOTICE = "Dry run: nothing was written";
const NO_LEDGER_ENTRY = "none, nothing changed";

export function renderReport(report: SleepReport | SleepPreview): string {
  return escapeHidden(reportText(report));
}

function reportText(report: SleepReport | SleepPreview): string {
  const archived = report.archived.map(
    (entry) => `  ${entry.id} (${entry.reason}${entry.supersededBy === null ? "" : ` of ${entry.supersededBy}`})`,
  );
  const { clusters, decisions, notes } = report.candidates;
  return [
    ...("dryRun" in report ? [DRY_RUN_NOTICE] : []),
    `Pruned journals: ${report.pruned.length === 0 ? NONE : report.pruned.map((item) => item.task).join(", ")}`,
    `Archived entries: ${archived.length === 0 ? NONE : ""}`.trimEnd(),
    ...archived,
    `Active knowledge: ${report.activeBytes} of ${report.maxBytes} bytes`,
    ...(report.protectedBytes === undefined ? [] : [protectedLine(report.protectedBytes, report.maxBytes)]),
    `Candidates: ${clusters.length} merge clusters, ${notes.length} unpromoted notes, ${decisions.length} overlapping decision pairs`,
    ...clusters.map(
      (cluster) => `  merge? ${cluster.ids.join(", ")} (similarity ${cluster.similarity}${differed(cluster)})`,
    ),
    ...notes.map((item) => `  promote? ${item.task} note ${item.note}: ${item.text.split("\n")[0] ?? ""}`),
    ...decisions.map((pair) => `  reconcile? ${pair.ids.join(" and ")}`),
    ...("changes" in report ? renderChanges(report.changes) : []),
    ...("ledger" in report ? [`Ledger entry: ${report.ledger ?? NO_LEDGER_ENTRY}`] : []),
  ].join("\n");
}

function protectedLine(held: number, maxBytes: number): string {
  return `Constraints and decisions alone hold ${held} bytes, over knowledge.maxBytes (${maxBytes}), so the pass archived nothing for the budget; a person archives a constraint or decision, or raises knowledge.maxBytes`;
}

function differed(cluster: MergeCluster): string {
  return cluster.differences === undefined ? "" : `; differs in ${cluster.differences.join(", ")}`;
}

export function renderApplied(applied: AppliedProposal | ProposalPreview): string {
  return escapeHidden(appliedText(applied));
}

function appliedText(applied: AppliedProposal | ProposalPreview): string {
  return [
    ...("dryRun" in applied ? [DRY_RUN_NOTICE] : []),
    `Created: ${applied.created.length === 0 ? NONE : applied.created.map((entry) => entry.id).join(", ")}`,
    `Archived: ${applied.archived.length === 0 ? NONE : applied.archived.map((entry) => entry.id).join(", ")}`,
    `Promoted notes: ${applied.promoted.length === 0 ? NONE : applied.promoted.map((item) => `${item.task} ${item.notes.join(", ")}`).join("; ")}`,
    ...("changes" in applied ? renderChanges(applied.changes) : []),
    ...("ledger" in applied ? [`Ledger entry: ${applied.ledger}`] : []),
  ].join("\n");
}

export function renderUndone(undone: UndoReport | UndoPreview): string {
  return escapeHidden(undoneText(undone));
}

function undoneText(undone: UndoReport | UndoPreview): string {
  const ids = (files: readonly { id: string }[]): string =>
    files.length === 0 ? NONE : files.map((file) => file.id).join(", ");
  const notes = undone.unpromoted.map((item) => `${item.task} ${item.notes.join(", ")}`).join("; ");
  return [
    ...("dryRun" in undone ? [DRY_RUN_NOTICE] : []),
    `Undoing sleep entry ${undone.undoes}`,
    `Restored: ${ids(undone.restored)}`,
    `Removed: ${ids(undone.removed)}`,
    `Reopened notes: ${notes === "" ? NONE : notes}`,
    ...(undone.journalsNotRestored.length === 0
      ? []
      : [`Pruned journals are not restored: ${undone.journalsNotRestored.join(", ")}`]),
    ...("ledger" in undone ? [`Ledger entry: ${undone.ledger}`] : []),
  ].join("\n");
}

export function renderDue(result: DueResult): string {
  const { due, sleep } = result;
  if (sleep === null) {
    return `Sleep is not due: no journals of done tasks, ${due.activeBytes} of ${due.maxBytes} bytes of active knowledge, no stale entries, no candidates`;
  }
  return [`Sleep is due: ${due.reasons.join(", ")}`, renderReport(sleep)].join("\n");
}

function renderChanges(changes: readonly EntryChange[]): string[] {
  return changes.flatMap((change) => {
    const successor = change.supersededBy === null ? "" : ` by ${change.supersededBy}`;
    return [`${change.change} ${change.id} (${change.reason}${successor})`, ...change.diff.map((line) => `  ${line}`)];
  });
}

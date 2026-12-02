import type { SleepPreview, SleepReport } from "../../services/sleep";
import type { AppliedProposal, ProposalPreview } from "../../services/sleep-apply";
import type { EntryChange } from "../../services/sleep-changes";

const NONE = "none";
const DRY_RUN_NOTICE = "Dry run: nothing was written";

export function renderReport(report: SleepReport | SleepPreview): string {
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
    `Candidates: ${clusters.length} merge clusters, ${notes.length} unpromoted notes, ${decisions.length} overlapping decision pairs`,
    ...clusters.map((cluster) => `  merge? ${cluster.ids.join(", ")} (similarity ${cluster.similarity})`),
    ...notes.map((item) => `  promote? ${item.task} note ${item.note}: ${item.text.split("\n")[0] ?? ""}`),
    ...decisions.map((pair) => `  reconcile? ${pair.ids.join(" and ")}`),
    ...("changes" in report ? renderChanges(report.changes) : []),
    ...("ledger" in report ? [`Ledger entry: ${report.ledger}`] : []),
  ].join("\n");
}

export function renderApplied(applied: AppliedProposal | ProposalPreview): string {
  return [
    ...("dryRun" in applied ? [DRY_RUN_NOTICE] : []),
    `Created: ${applied.created.length === 0 ? NONE : applied.created.map((entry) => entry.id).join(", ")}`,
    `Archived: ${applied.archived.length === 0 ? NONE : applied.archived.map((entry) => entry.id).join(", ")}`,
    `Promoted notes: ${applied.promoted.length === 0 ? NONE : applied.promoted.map((item) => `${item.task} ${item.notes.join(", ")}`).join("; ")}`,
    ...("changes" in applied ? renderChanges(applied.changes) : []),
    ...("ledger" in applied ? [`Ledger entry: ${applied.ledger}`] : []),
  ].join("\n");
}

function renderChanges(changes: readonly EntryChange[]): string[] {
  return changes.flatMap((change) => {
    const successor = change.supersededBy === null ? "" : ` by ${change.supersededBy}`;
    return [`${change.change} ${change.id} (${change.reason}${successor})`, ...change.diff.map((line) => `  ${line}`)];
  });
}

import type { SleepReport } from "../../services/sleep";
import type { AppliedProposal } from "../../services/sleep-apply";

const NONE = "none";

export function renderReport(report: SleepReport): string {
  const archived = report.archived.map(
    (entry) => `  ${entry.id} (${entry.reason}${entry.supersededBy === null ? "" : ` of ${entry.supersededBy}`})`,
  );
  const { clusters, decisions, notes } = report.candidates;
  return [
    `Pruned journals: ${report.pruned.length === 0 ? NONE : report.pruned.map((item) => item.task).join(", ")}`,
    `Archived entries: ${archived.length === 0 ? NONE : ""}`.trimEnd(),
    ...archived,
    `Active knowledge: ${report.activeBytes} of ${report.maxBytes} bytes`,
    `Candidates: ${clusters.length} merge clusters, ${notes.length} unpromoted notes, ${decisions.length} overlapping decision pairs`,
    ...clusters.map((cluster) => `  merge? ${cluster.ids.join(", ")} (similarity ${cluster.similarity})`),
    ...notes.map((item) => `  promote? ${item.task} note ${item.note}: ${item.text.split("\n")[0] ?? ""}`),
    ...decisions.map((pair) => `  reconcile? ${pair.ids.join(" and ")}`),
    `Ledger entry: ${report.ledger}`,
  ].join("\n");
}

export function renderApplied(applied: AppliedProposal): string {
  return [
    `Created: ${applied.created.length === 0 ? NONE : applied.created.map((entry) => entry.id).join(", ")}`,
    `Archived: ${applied.archived.length === 0 ? NONE : applied.archived.map((entry) => entry.id).join(", ")}`,
    `Promoted notes: ${applied.promoted.length === 0 ? NONE : applied.promoted.map((item) => `${item.task} ${item.notes.join(", ")}`).join("; ")}`,
    `Ledger entry: ${applied.ledger}`,
  ].join("\n");
}

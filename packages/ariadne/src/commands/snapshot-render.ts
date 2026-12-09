import { escapeHidden } from "../domain/visible-text";
import type { SnapshotListing, SnapshotRow, SnapshotView } from "../services/snapshots/query";
import type { RestoreReport } from "../services/snapshots/restore";
import type { SaveResult } from "../services/snapshots/save";
import type { SnapshotEntry } from "../services/snapshots/types";

const NONE = "none";

export function renderSave(result: SaveResult): string {
  return escapeHidden(saveText(result));
}

function saveText(result: SaveResult): string {
  const warnings = result.warnings.map((warning) => `warning: ${warning}`);
  if (!result.saved) {
    return [
      `Nothing changed since snapshot ${result.id} of task "${result.task}"; no new snapshot was written`,
      ...warnings,
    ].join("\n");
  }
  const stage = result.stage === null ? result.status : `stage ${result.stage}`;
  const pruned = result.pruned.length === 0 ? [] : [`Pruned the oldest: ${result.pruned.join(", ")}`];
  return [
    `Saved snapshot ${result.id} of task "${result.task}" (${stage}, ${count(result.artifacts.length, "artifact")}, context of about ${result.context.estimatedTokens} tokens)`,
    ...pruned,
    ...warnings,
  ].join("\n");
}

export function renderListing(listing: SnapshotListing): string {
  const rows = listing.entries.map(renderRow);
  const broken = listing.unreadable.map(({ id, problem }) => `${id}  unreadable  ${problem}`);
  if (rows.length === 0 && broken.length === 0) return "No snapshots yet. Run 'ari memory --snapshot' to save one";
  return escapeHidden([...rows, ...broken].join("\n"));
}

export function renderView(view: SnapshotView): string {
  return escapeHidden(viewText(view));
}

function viewText({ entry, integrity }: SnapshotView): string {
  const problems = integrity.ok ? [] : [`Integrity: ${integrity.problems.join("; ")}`];
  if (entry.kind === "restore") return [...heading(entry), ...restoreLines(entry), ...problems].join("\n");
  const { artifacts, context, contract, notes, record } = entry;
  const files = artifacts.map(({ file, path }) => `  ${path}  ${file.sha256}`);
  return [
    ...heading(entry),
    `Reason: ${entry.reason ?? NONE}`,
    `Pack: ${record.pack}; stage ${record.stageName ?? "none"} (${record.stage + 1}); status ${record.status}`,
    `Contract: ${contract.sha256}`,
    `Artifacts: ${files.length === 0 ? NONE : ""}`.trimEnd(),
    ...files,
    `Notes: ${notes.length}`,
    `Context pack: about ${context.estimatedTokens} tokens of ${context.budget}; knowledge ${context.knowledge.join(", ") || NONE}`,
    ...(entry.pruned.length === 0 ? [] : [`Pruned: ${entry.pruned.join(", ")}`]),
    ...problems,
    "",
    context.text,
  ].join("\n");
}

export function renderRestore(report: RestoreReport): string {
  const verb = report.dryRun ? "Would write" : "Wrote";
  const written = report.written.map((row) => `  ${verb.toLowerCase()} ${row.path}`);
  const unchanged = report.unchanged.map((path) => `  unchanged ${path}`);
  const skipped = report.notRestored.map((row) => `  not restored ${row.path}: ${row.reason}`);
  const summary = report.dryRun
    ? `Dry run: restoring snapshot ${report.snapshot} would write ${count(report.written.length, "file")}`
    : `Restored snapshot ${report.snapshot} of task "${report.task}": ${count(report.written.length, "file")} written`;
  return escapeHidden(
    [
      summary,
      ...written,
      ...unchanged,
      ...skipped,
      ...(report.notice === null ? [] : [report.notice]),
      ...(report.ledger === null ? [] : [`Logged as ${report.ledger}`]),
      "",
      report.context.text,
    ].join("\n"),
  );
}

function renderRow(row: SnapshotRow): string {
  if (row.kind === "restore") {
    return `${row.id}  restore of ${row.restores ?? "?"}  ${row.task}  ${count(row.artifacts.length, "file")}`;
  }
  const where = `${row.stage ?? NONE} (${row.status ?? NONE})`;
  const reason = row.reason === null ? "" : `  ${row.reason}`;
  return `${row.id}  save ${row.trigger ?? ""}  ${row.task}  ${where}  ${count(row.artifacts.length, "artifact")}${reason}`;
}

function heading(entry: SnapshotEntry): string[] {
  const kind = entry.kind === "save" ? `save, ${entry.trigger}` : `restore of ${entry.restores}`;
  return [`Snapshot ${entry.id} (${kind}) of task "${entry.task}"`, `Taken: ${entry.at}`];
}

function restoreLines(entry: Extract<SnapshotEntry, { kind: "restore" }>): string[] {
  const rows = entry.written.map(
    (file) => `  ${file.path}  now ${file.sha256}; before ${file.before?.sha256 ?? "absent"}`,
  );
  return [
    `Wrote ${count(rows.length, "file")}:`,
    ...rows,
    ...(entry.pruned.length === 0 ? [] : [`Pruned: ${entry.pruned.join(", ")}`]),
  ];
}

function count(amount: number, noun: string): string {
  return `${amount} ${amount === 1 ? noun : `${noun}s`}`;
}

import { compareStrings } from "../../domain/compare";
import { type EntryFilter, tierOf } from "../../domain/entry-filter";
import { IMPORTED_MARK, isImported, LOCAL_MARK } from "../../domain/quote";
import type { KnowledgeEntry, KnowledgeKind } from "../../domain/types";
import { escapeHidden } from "../../domain/visible-text";
import type { SnapshotRow } from "../../services/snapshots/query";
import type { TaskNotesRow } from "../../services/task-notes";
import { firstLine } from "./memory-render";

export type Option<T extends string = string> = { value: T; label: string; hint?: string; disabled?: boolean };

export const LABEL_MARGIN = 6;
const DEFAULT_COLUMNS = 80;
const ELLIPSIS = "…";
const LINE_BREAKS = /[\t\n]+/g;
const KIND_ORDER: readonly KnowledgeKind[] = ["constraint", "decision", "gotcha", "pattern", "fact"];
const LOCAL_TIER = LOCAL_MARK.trim().slice(1, -1);
const NONE = "none";

export function visible(text: string): string {
  return escapeHidden(text).replace(LINE_BREAKS, " ");
}

export function label(text: string): string {
  const width = (process.stdout.columns ?? DEFAULT_COLUMNS) - LABEL_MARGIN;
  const line = visible(text);
  if (Bun.stringWidth(line) <= width) return line;
  return `${Bun.sliceAnsi(line, 0, width - 1)}${ELLIPSIS}`;
}

export function option<T extends string>(value: T, text: string, hint?: string, disabled?: boolean): Option<T> {
  return {
    label: label(text),
    value,
    ...(hint === undefined ? {} : { hint: visible(hint) }),
    ...(disabled === true ? { disabled } : {}),
  };
}

export function unreadable(error: unknown): string {
  return `unreadable: ${error instanceof Error ? error.message : String(error)}`;
}

export function byEntryOrder(left: KnowledgeEntry, right: KnowledgeEntry): number {
  return (
    statusRank(left) - statusRank(right) ||
    KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind) ||
    compareStrings(right.created, left.created) ||
    compareStrings(left.id, right.id)
  );
}

export function entryLabel(entry: KnowledgeEntry): string {
  return `${entry.kind} ${entry.id}${isImported(entry) ? IMPORTED_MARK : ""}: ${firstLine(entry.text)}`;
}

export function entryHint(entry: KnowledgeEntry): string {
  const tier = tierOf(entry) === "local" ? LOCAL_TIER : "committed";
  const scope = entry.scope.length === 0 ? "all paths" : entry.scope.join(", ");
  const from = entry.sources.length === 0 ? NONE : entry.sources.join(", ");
  return `${entry.status}, ${tier}, scope ${scope}, from ${from}`;
}

export function entryOption(entry: KnowledgeEntry, hintPrefix = ""): Option {
  return option(`entry:${entry.id}`, entryLabel(entry), `${hintPrefix}${entryHint(entry)}`);
}

export function taskOption(row: TaskNotesRow): Option {
  return option(
    `task:${row.id}`,
    `${row.id}  ${row.status}  ${row.title}`,
    `${row.notes} notes, ${row.unpromoted} unpromoted, ${row.answers} answers, ${row.entries} entries`,
  );
}

export function snapshotOption(row: SnapshotRow): Option {
  const reason = row.reason === null ? "" : `, ${row.reason}`;
  const hint =
    row.kind === "restore"
      ? `restore of ${row.restores ?? "?"}`
      : `save ${row.trigger ?? ""}, ${row.stage ?? NONE} (${row.status ?? NONE})${reason}`;
  return option(`snapshot:${row.id}`, `${row.id}  ${row.task}`, hint);
}

export function filterSummary(filter: EntryFilter, all: boolean): string {
  const parts = [
    ...(filter.kinds.length === 0 ? [] : [`kinds ${filter.kinds.join(", ")}`]),
    ...(all ? ["active and archived"] : []),
    ...(filter.tier === null ? [] : [`${filter.tier} only`]),
    ...(filter.task === null ? [] : [`from ${filter.task}`]),
    ...(filter.paths.length === 0 ? [] : [`paths ${filter.paths.join(", ")}`]),
  ];
  return parts.length === 0 ? NONE : parts.join("; ");
}

export function count(amount: number, noun: string, plural = `${noun}s`): string {
  return `${amount} ${amount === 1 ? noun : plural}`;
}

function statusRank(entry: KnowledgeEntry): number {
  return entry.status === "active" ? 0 : 1;
}

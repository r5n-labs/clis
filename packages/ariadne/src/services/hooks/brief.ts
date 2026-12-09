import { errorMessage } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { code, entryMarks, isImported } from "../../domain/quote";
import { utf8ByteLength } from "../../domain/tokens";
import type { KnowledgeEntry, Task } from "../../domain/types";
import { isProtected } from "../knowledge";
import { compareTimestampIds, ENTRY_EXTENSION, timestampedFiles } from "../ledger-files";
import { listLocalKnowledge } from "../local-knowledge";
import { readSnapshot, snapshotDirectory } from "../snapshots/store";
import { listKnowledge, listTasks } from "../store";
import type { ActiveWorkspace } from "./active";

export type Brief = { text: string; warnings: string[] };

type Part = "tasks" | "snapshot" | "rules";
type Candidate = { part: Part; text: string };
type Kept = Record<Part, string[]>;

const BLOCK_SEPARATOR = "\n\n";
const ITEM_SEPARATOR = "\n";
const WHITESPACE = /\s+/g;
const REASON_LIMIT = 60;
const SNAPSHOT_SCAN_LIMIT = 40;
const ELLIPSIS = "...";
const PART_ORDER: readonly Part[] = ["tasks", "snapshot", "rules"];
const HEADINGS: Readonly<Record<Part, string | null>> = {
  rules: "Constraints and decisions:",
  snapshot: null,
  tasks: "Tasks:",
};
const STATUS_ORDER: Readonly<Record<string, number>> = { active: 0, ready: 1 };
const NO_TASKS = "No Ariadne tasks yet. Create one with 'ari task --new \"<title>\"'.";
const UNREADABLE = "Ariadne could not list the tasks of this repository. Run 'ari next' to see why.";
const NONE_LISTED = "No task is active in this worktree and none is ready to start. Run 'ari next'.";
const SOME_LISTED = "No task is active in this worktree. Run 'ari next' for the next action.";

export function sessionBrief(workspace: ActiveWorkspace): Brief {
  const warnings: string[] = [];
  const { root, state } = workspace;
  const listing = attempt(warnings, "tasks", () => listTasks(root, workspace.config), null);
  const entries = attempt(
    warnings,
    "knowledge",
    () => [...listKnowledge(root), ...listLocalKnowledge(workspace.local)],
    [],
  );
  const all = listing?.tasks ?? [];
  const active = all.filter((task) => task.record.status === "active");
  const tasks = startable(all, active).map(taskLine);
  const snapshot = attempt(warnings, "snapshots", () => latestSnapshotLine(state, active), null);
  const rules = entries.filter(isBriefRule).sort(byId).map(ruleLine);
  const status = statusLine(listing === null ? null : all.length + listing.invalid.length, tasks.length);
  const candidates: Candidate[] = [
    ...tasks.map((text) => ({ part: "tasks" as const, text })),
    ...(snapshot === null ? [] : [{ part: "snapshot" as const, text: snapshot }]),
    ...rules.map((text) => ({ part: "rules" as const, text })),
  ];
  return { text: withinBudget(status, candidates, workspace.config.context.briefBytes), warnings };
}

function statusLine(known: number | null, listed: number): string {
  if (known === null) return UNREADABLE;
  if (known === 0) return NO_TASKS;
  return listed === 0 ? NONE_LISTED : SOME_LISTED;
}

function attempt<T>(warnings: string[], what: string, read: () => T, fallback: T): T {
  try {
    return read();
  } catch (error) {
    warnings.push(`ari left the ${what} out of the session brief (${errorMessage(error)})`);
    return fallback;
  }
}

function startable(tasks: readonly Task[], active: readonly Task[]): Task[] {
  const done = new Set(tasks.filter((task) => task.record.status === "done").map((task) => task.contract.id));
  const ready = tasks.filter(
    (task) => task.record.status === "ready" && task.contract.depends.every((id) => done.has(id)),
  );
  return [...active, ...ready].sort(
    (left, right) =>
      (STATUS_ORDER[left.record.status] ?? 0) - (STATUS_ORDER[right.record.status] ?? 0) ||
      compareStrings(left.contract.id, right.contract.id),
  );
}

function taskLine({ contract, record }: Task): string {
  return `- ${contract.id}: ${oneLine(contract.title)} (${contract.pack}, ${record.status})`;
}

function isBriefRule(entry: KnowledgeEntry): boolean {
  return entry.status === "active" && isProtected(entry) && entry.scope.length === 0;
}

function byId(left: KnowledgeEntry, right: KnowledgeEntry): number {
  return compareStrings(left.id, right.id);
}

function ruleLine(entry: KnowledgeEntry): string {
  const text = oneLine(entry.text);
  return `- ${entry.kind} \`${entry.id}\`${entryMarks(entry)}: ${isImported(entry) ? code(text) : text}`;
}

function latestSnapshotLine(state: string, active: readonly Task[]): string | null {
  const ids = new Set(active.map((task) => task.contract.id));
  if (ids.size === 0) return null;
  const names = timestampedFiles(snapshotDirectory(state));
  const newest = names.map((name) => name.slice(0, -ENTRY_EXTENSION.length)).sort((a, b) => compareTimestampIds(b, a));
  for (const id of newest.slice(0, SNAPSHOT_SCAN_LIMIT)) {
    const entry = readable(state, id);
    if (entry === null || entry.kind !== "save" || !ids.has(entry.task)) continue;
    const why = oneLine(entry.reason ?? entry.trigger);
    const reason = why.length > REASON_LIMIT ? `${why.slice(0, REASON_LIMIT - ELLIPSIS.length)}${ELLIPSIS}` : why;
    return `Latest snapshot of an active task: ${id} of "${entry.task}" (${reason}); 'ari memory --snapshots ${id}' prints what it saved.`;
  }
  return null;
}

function readable(state: string, id: string): ReturnType<typeof readSnapshot> | null {
  try {
    return readSnapshot(state, id);
  } catch {
    return null;
  }
}

function withinBudget(status: string, candidates: readonly Candidate[], limit: number): string {
  const everything = render(status, keep(candidates), null);
  if (utf8ByteLength(everything) <= limit) return everything;
  const reserve = utf8ByteLength(`${BLOCK_SEPARATOR}${omission(candidates.length)}`);
  const kept: Candidate[] = [];
  for (const candidate of PART_ORDER.flatMap((part) => candidates.filter((item) => item.part === part))) {
    const trial = [...kept, candidate];
    if (utf8ByteLength(render(status, keep(trial), null)) + reserve <= limit) kept.push(candidate);
  }
  const left = candidates.length - kept.length;
  return cutToBytes(render(status, keep(kept), left === 0 ? null : omission(left)), limit);
}

function keep(candidates: readonly Candidate[]): Kept {
  const kept: Kept = { rules: [], snapshot: [], tasks: [] };
  for (const { part, text } of candidates) kept[part].push(text);
  return kept;
}

function render(status: string, kept: Kept, note: string | null): string {
  const blocks = PART_ORDER.flatMap((part) => {
    const items = kept[part];
    if (items.length === 0) return [];
    const heading = HEADINGS[part];
    return [heading === null ? items.join(ITEM_SEPARATOR) : [heading, ...items].join(ITEM_SEPARATOR)];
  });
  return [status, ...blocks, ...(note === null ? [] : [note])].join(BLOCK_SEPARATOR);
}

function omission(count: number): string {
  const items = count === 1 ? "item" : "items";
  return `Left out to fit context.briefBytes: ${count} ${items}. 'ari task' and 'ari memory' show everything.`;
}

function oneLine(text: string): string {
  return text.replace(WHITESPACE, " ").trim();
}

function cutToBytes(text: string, limit: number): string {
  let used = 0;
  let end = 0;
  for (const character of text) {
    used += utf8ByteLength(character);
    if (used > limit) break;
    end += character.length;
  }
  return text.slice(0, end);
}

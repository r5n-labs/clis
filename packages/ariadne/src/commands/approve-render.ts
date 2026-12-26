import { escapeHidden } from "../domain/visible-text";
import type { InboxItem } from "../services/approvals/items";

export type InboxDocument = { items: InboxItem[] };

const NOTHING_WAITS = "Nothing waits for a person";
const NO_CODE = "--------";
const ITEM_INDENT = "  ";
const LINE_INDENT = "      ";
const FURTHER_LINE = `\n${LINE_INDENT}    `;
const NEEDS_TEXT: Record<NonNullable<InboxItem["needs"]>, string> = {
  answer: "needs a person's answer",
  reason: "needs a person's reason",
};

export function renderInbox({ items }: InboxDocument): string {
  if (items.length === 0) return `${NOTHING_WAITS}.`;
  return [`${heading(items)}:`, ...items.flatMap(itemLines)].join("\n");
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
    ...(item.needs === null ? [] : [`${LINE_INDENT}${NEEDS_TEXT[item.needs]}`]),
    ...(item.reason === null ? [] : [`${LINE_INDENT}refused: ${visible(item.reason)}`]),
  ];
}

function visible(text: string): string {
  return escapeHidden(text).replaceAll("\n", FURTHER_LINE);
}

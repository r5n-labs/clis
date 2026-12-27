import { multiselect, text } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import type { Candidate, InboxItem, InboxNeed } from "../services/approvals/items";

const PICK_MESSAGE = "Which decisions do you want to record?";
const HINT_CHARS = 100;
const ELLIPSIS = "…";
const EMPTY_TEXT = "Type a text, or press Esc to record nothing";
const TYPED: Record<InboxNeed, string> = { answer: "needs a typed answer", reason: "needs a typed reason" };
const LABELS: Record<InboxItem["kind"], (item: InboxItem) => string> = {
  answer: ({ task }) => `Answer ${task}`,
  config: ({ worktree }) => `Trust the commands of ${worktree}`,
  contract: ({ task }) => `Accept the changed contract of ${task}`,
  stage: ({ stage, task }) => `Approve the ${stage} stage of ${task}`,
};

export async function pickCandidates(open: readonly Candidate[]): Promise<Candidate[]> {
  if (open.length === 1) return [...open];
  const picked = await multiselect<string>({
    message: PICK_MESSAGE,
    options: Object.entries(open)
      .toSorted(([, left], [, right]) => Number(needsText(left)) - Number(needsText(right)))
      .map(([value, { item }]) => ({ hint: hintOf(item), label: oneLine(LABELS[item.kind](item)), value })),
    required: true,
  });
  return open.filter((_, index) => picked.includes(String(index)));
}

export async function missingText({ item }: Candidate): Promise<string | null> {
  if (item.needs === null) return null;
  const typed = await text({
    message: askedFor(item),
    validate: (value) => (value === undefined || value.trim() === "" ? EMPTY_TEXT : undefined),
  });
  return typed.trim();
}

function needsText({ item }: Candidate): boolean {
  return item.needs !== null;
}

function hintOf({ lines, needs }: InboxItem): string {
  return shortened([...(needs === null ? [] : [TYPED[needs]]), ...lines].join("; "));
}

function askedFor(item: InboxItem): string {
  const shown = item.lines.map(escapeHidden).join("\n");
  return item.needs === "answer"
    ? `Your answer to ${item.task}\n${shown}`
    : `Why do you accept the changed contract of ${item.task}?\n${shown}`;
}

function shortened(line: string): string {
  const shown = oneLine(line);
  return shown.length <= HINT_CHARS ? shown : `${shown.slice(0, HINT_CHARS - ELLIPSIS.length)}${ELLIPSIS}`;
}

function oneLine(line: string): string {
  return escapeHidden(line.replace(/\s+/g, " "));
}

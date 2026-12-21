import { NEW_TASK_COMMAND } from "../../domain/commands";
import { count } from "../../domain/plural";
import { entryMarks, fenced, indent, isImported, isLocalId, LOCAL_MARK } from "../../domain/quote";
import type { KnowledgeEntry } from "../../domain/types";
import { escapeHidden } from "../../domain/visible-text";
import type { KnowledgeListing, KnowledgeSearch, KnowledgeView } from "../../services/knowledge";
import type { TaskAnswer, TaskNote, TaskNotes, TaskNotesListing } from "../../services/task-notes";

const SCORE_DECIMALS = 2;
const TEXT_INDENT = "  ";
const ITEM_INDENT = "  ";
const FURTHER_INDENT = "      ";
const NONE = "none";

export function renderEntries(listing: KnowledgeListing): string {
  return escapeHidden(
    listing.entries.length === 0 ? "No knowledge entries" : listing.entries.map(entrySummary).join("\n"),
  );
}

export function renderSearch(search: KnowledgeSearch): string {
  if (search.matches.length === 0) return escapeHidden(`No knowledge entry matches "${search.query}"`);
  return escapeHidden(
    search.matches.map((match) => `${match.score.toFixed(SCORE_DECIMALS)} ${entrySummary(match.entry)}`).join("\n"),
  );
}

export function renderEntry(view: KnowledgeView): string {
  const { entry } = view;
  return escapeHidden(
    [
      `${entry.id} (${entry.kind}, ${entry.status})${entryMarks(entry)}`,
      `Scope: ${list(entry.scope)}`,
      `Sources: ${list(entry.sources)}`,
      `Created: ${entry.created}`,
      `Used by done tasks: ${view.uses}`,
      ...(entry.supersedes.length === 0 ? [] : [`Supersedes: ${list(entry.supersedes)}`]),
      ...(entry.supersededBy === null ? [] : [`Superseded by: ${entry.supersededBy}`]),
      "",
      isImported(entry) ? `${TEXT_INDENT}${indent(fenced(entry.text))}` : entry.text,
    ].join("\n"),
  );
}

export function renderArchived(entry: KnowledgeEntry): string {
  const successor = entry.supersededBy === null ? "" : `, superseded by ${entry.supersededBy}`;
  return `Archived ${entry.kind} ${entry.id}${localMark(entry)}${successor}`;
}

export function renderUnarchived(entry: KnowledgeEntry): string {
  return `Restored ${entry.kind} ${entry.id}${localMark(entry)}`;
}

export function renderNotesListing(listing: TaskNotesListing): string {
  const rows = listing.tasks.map(
    (row) =>
      `${row.id}  ${row.status}  ${count(row.notes, "note")} (${row.unpromoted} unpromoted), ${count(row.answers, "answer")}, ${count(row.entries, "entry", "entries")}  ${row.title}`,
  );
  const broken = listing.invalid.map(({ id, problem }) => `${id}  unreadable  ${problem}`);
  if (rows.length === 0 && broken.length === 0) return `No tasks yet. Run '${NEW_TASK_COMMAND}'`;
  return escapeHidden([...rows, ...broken].join("\n"));
}

export function renderTaskNotes(notes: TaskNotes): string {
  const { task } = notes;
  return escapeHidden(
    [
      `${task.id}: ${task.title}`,
      `Status: ${task.status}  Pack: ${task.pack}`,
      `Scope: ${list(task.scope)}`,
      ...section("Notes", notes.notes.map(noteLines)),
      ...section("Answers", notes.answers.map(answerLines)),
      ...section(
        "Entries from this task",
        notes.entries.map((entry) => [entryLine(entry)]),
      ),
      `Entries it used: ${list(notes.used)}`,
      `Snapshots in this worktree: ${notes.snapshots.length}; ari memory --snapshots --task ${task.id} lists them`,
    ].join("\n"),
  );
}

function entrySummary(entry: KnowledgeEntry): string {
  const status = entry.status === "active" ? "" : ` [${entry.status}]`;
  return `${entry.id} (${entry.kind})${status}${entryMarks(entry)}: ${firstLine(entry.text)}`;
}

function localMark(entry: KnowledgeEntry): string {
  return isLocalId(entry.id) ? LOCAL_MARK : "";
}

export function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

function entryLine(entry: KnowledgeEntry): string {
  const archived = entry.status === "archived" ? " (archived)" : "";
  return `${ITEM_INDENT}${entry.kind} ${entry.id}${archived}${entryMarks(entry)}: ${firstLine(entry.text)}`;
}

function noteLines(note: TaskNote): string[] {
  const [first = "", ...further] = note.text.split("\n");
  const promoted = note.promoted ? " (promoted)" : "";
  return [`${ITEM_INDENT}${note.index} ${note.at} ${first}${promoted}`, ...further.map(furtherLine)];
}

function answerLines(answer: TaskAnswer): string[] {
  const asked = answer.askedAt === null ? [] : multiline(`${answer.askedAt} asked: ${answer.question ?? ""}`);
  const answered =
    answer.answeredAt === null
      ? [`${ITEM_INDENT}waiting for an answer`]
      : multiline(`${answer.answeredAt} answered: ${answer.answer ?? ""}`);
  return [...asked, ...answered];
}

function multiline(text: string): string[] {
  const [first = "", ...further] = text.split("\n");
  return [`${ITEM_INDENT}${first}`, ...further.map(furtherLine)];
}

function furtherLine(line: string): string {
  return `${FURTHER_INDENT}${line}`;
}

function section(title: string, items: readonly string[][]): string[] {
  return items.length === 0 ? [`${title}: ${NONE}`] : [`${title}:`, ...items.flat()];
}

function list(values: readonly string[]): string {
  return values.length === 0 ? NONE : values.join(", ");
}

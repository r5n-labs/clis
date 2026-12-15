import type { KnowledgeEntry } from "./types";

export const LOCAL_ID_PREFIX = "local:";
export const LOCAL_MARK = " (local: never copy into a committed file)";
export const IMPORTED_MARK = " (imported)";
export const HIDDEN_LOCAL_ID = "<local id>";

const MIN_FENCE = 3;
const BACKTICK_RUNS = /`+/g;
const TRAILING_NEWLINES = /\n+$/;
const CONTINUATION = /\n/g;
const ITEM_INDENT = "\n  ";
const LOCAL_ID_TEXT = /local:[0-9a-f]{12}(?:-\d+)?/gi;
const IMPORTED_SOURCE = /^[a-z][a-z0-9-]*-memory:[0-9a-f]{64}$/;

export function code(text: string): string {
  const fence = "`".repeat(longestBacktickRun(text) + 1);
  const padding = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${padding}${text}${padding}${fence}`;
}

export function fenced(text: string): string {
  const fence = "`".repeat(Math.max(MIN_FENCE, longestBacktickRun(text) + 1));
  return `${fence}\n${text.replace(TRAILING_NEWLINES, "")}\n${fence}`;
}

export function longestBacktickRun(text: string): number {
  return Math.max(0, ...[...text.matchAll(BACKTICK_RUNS)].map((match) => match[0].length));
}

export function indent(text: string): string {
  return text.replace(CONTINUATION, ITEM_INDENT);
}

export function isImportedSource(source: string): boolean {
  return IMPORTED_SOURCE.test(source);
}

export function isImported(entry: Pick<KnowledgeEntry, "sources">): boolean {
  return entry.sources.some(isImportedSource);
}

export function isLocalId(id: string): boolean {
  return id.startsWith(LOCAL_ID_PREFIX);
}

export function withoutLocalIds(text: string): string {
  return text.replace(LOCAL_ID_TEXT, HIDDEN_LOCAL_ID);
}

export function entryMarks(entry: Pick<KnowledgeEntry, "id" | "sources">): string {
  return `${isImported(entry) ? IMPORTED_MARK : ""}${isLocalId(entry.id) ? LOCAL_MARK : ""}`;
}

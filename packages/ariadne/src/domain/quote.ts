import type { KnowledgeEntry } from "./types";

export const LOCAL_ID_PREFIX = "local:";
export const LOCAL_MARK = " (local: never copy into a committed file)";
export const IMPORTED_MARK = " (imported)";
export const HIDDEN_LOCAL_ID = "<local id>";
export const ITEM_MARGIN = "  ";
export const NESTED_MARGIN = "    ";

const MIN_FENCE = 3;
const BACKTICK_RUNS = /`+/g;
const TRAILING_NEWLINES = /\n+$/;
const CONTINUATION = /\n/g;
const LINE_BREAK = /[\n\r\v\f\u{85}\u{2028}\u{2029}]/u;
const LINE_BREAKS = /\r\n|[\n\r\v\f\u{85}\u{2028}\u{2029}]/gu;
const LINE_BREAK_OR_CONTROL = /[\p{Cc}\u{2028}\u{2029}]/u;
const ESCAPED_ON_ONE_LINE = new RegExp(LINE_BREAK_OR_CONTROL.source, "gu");
const OPENS_BLOCK = /^(?:$|[\s#>*+\-_<[]|`{3}|~{3}|\d{1,9}[.)](?:\s|$))/u;
const SHORT_ESCAPES: Readonly<Record<string, string>> = { "\t": "\\t", "\n": "\\n", "\r": "\\r" };
const HEX_RADIX = 16;
const ESCAPE_DIGITS = 4;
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

export function indent(text: string, margin = ITEM_MARGIN): string {
  return text.replace(CONTINUATION, `\n${margin}`);
}

export function hasLineBreak(text: string): boolean {
  return LINE_BREAK.test(text);
}

export function hasLineBreakOrControl(text: string): boolean {
  return LINE_BREAK_OR_CONTROL.test(text);
}

export function asLines(text: string): string {
  return text.replace(LINE_BREAKS, "\n");
}

export function oneLine(text: string): string {
  return text.replace(ESCAPED_ON_ONE_LINE, (character) => SHORT_ESCAPES[character] ?? unicodeEscape(character));
}

export function fencedBlock(text: string, margin = ITEM_MARGIN): string {
  return `\n${margin}${indent(fenced(asLines(text)), margin)}`;
}

export function quoted(text: string, margin = ITEM_MARGIN): string {
  return hasLineBreak(text) ? fencedBlock(text, margin) : ` ${text}`;
}

export function itemStart(text: string): string {
  return OPENS_BLOCK.test(text) ? code(text) : text;
}

export function itemText(text: string, lead: string, margin = ITEM_MARGIN): string {
  return hasLineBreak(text) ? ` ${lead}:${fencedBlock(text, margin)}` : ` ${itemStart(text)}`;
}

function unicodeEscape(character: string): string {
  return `\\u${(character.codePointAt(0) ?? 0).toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}`;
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

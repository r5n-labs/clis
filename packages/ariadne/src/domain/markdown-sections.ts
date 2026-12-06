import { normaliseLineEndings } from "./front-matter";

export type MarkdownSection = { heading: string; key: string; line: number; body: string; prose: string[] };

export type MarkdownSections = { sections: MarkdownSection[]; unclosedComment: number | null };

export type Fence = { marker: string; length: number };
type Visible = { line: number; text: string; fenced: boolean };
type Stripped = { text: string; inside: boolean; fresh: boolean };
type Opened = { section: MarkdownSection; lines: Visible[] };

const COMMENT_OPEN = "<!--";
const COMMENT_CLOSE = "-->";
const BACKTICK = "`";
const SECTION_LEVEL = 2;
const FENCE_OPENING = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSING = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const CLOSING_HASHES = /(?:^|[ \t]+)#+[ \t]*$/;
const WHITESPACE = /\s+/g;

export function headingKey(text: string): string {
  return text.replace(WHITESPACE, " ").trim().toLowerCase();
}

export function readSections(text: string): MarkdownSections {
  const { unclosedComment, visible } = scan(normaliseLineEndings(text).split("\n"));
  const opened: Opened[] = [];
  let current: Opened | null = null;
  for (const line of visible) {
    const heading = line.fenced ? null : headingOf(line.text);
    if (heading !== null && heading.level <= SECTION_LEVEL) {
      current = heading.level === SECTION_LEVEL ? openSection(heading.text, line.line) : null;
      if (current !== null) opened.push(current);
      continue;
    }
    current?.lines.push(line);
  }
  return { sections: opened.map(finish), unclosedComment };
}

function openSection(heading: string, line: number): Opened {
  return { lines: [], section: { body: "", heading, key: headingKey(heading), line, prose: [] } };
}

function finish({ lines, section }: Opened): MarkdownSection {
  return {
    ...section,
    body: lines.map((line) => line.text).join("\n"),
    prose: lines.filter((line) => !line.fenced).map((line) => line.text),
  };
}

function headingOf(line: string): { level: number; text: string } | null {
  const match = HEADING.exec(line);
  if (match === null) return null;
  return { level: (match[1] ?? "").length, text: (match[2] ?? "").replace(CLOSING_HASHES, "").trim() };
}

function scan(lines: readonly string[]): { visible: Visible[]; unclosedComment: number | null } {
  const visible: Visible[] = [];
  let fence: Fence | null = null;
  let comment: number | null = null;
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    if (fence !== null) {
      visible.push({ fenced: true, line, text: raw });
      fence = closesFence(raw, fence) ? null : fence;
      continue;
    }
    const opening = comment === null ? openingFence(raw) : null;
    if (opening !== null) {
      fence = opening;
      visible.push({ fenced: true, line, text: raw });
      continue;
    }
    const stripped = stripComments(raw, comment !== null);
    comment = stripped.inside ? (stripped.fresh ? line : comment) : null;
    visible.push({ fenced: false, line, text: stripped.text });
  }
  return { unclosedComment: comment, visible };
}

export function openingFence(line: string): Fence | null {
  const match = FENCE_OPENING.exec(line);
  const run = match?.[1];
  if (run === undefined) return null;
  const marker = run.slice(0, 1);
  if (marker === BACKTICK && (match?.[2] ?? "").includes(BACKTICK)) return null;
  return { length: run.length, marker };
}

export function closesFence(line: string, fence: Fence): boolean {
  const run = FENCE_CLOSING.exec(line)?.[1];
  return run?.startsWith(fence.marker) === true && run.length >= fence.length;
}

function stripComments(line: string, startsInside: boolean): Stripped {
  let inside = startsInside;
  let fresh = false;
  let text = "";
  let position = 0;
  while (position < line.length) {
    if (inside) {
      const end = line.indexOf(COMMENT_CLOSE, position);
      if (end === -1) return { fresh, inside: true, text };
      inside = false;
      fresh = false;
      position = end + COMMENT_CLOSE.length;
      continue;
    }
    if (line.startsWith(COMMENT_OPEN, position)) {
      inside = true;
      fresh = true;
      position += COMMENT_OPEN.length;
      continue;
    }
    const end = line[position] === BACKTICK ? codeSpanEnd(line, position) : position + 1;
    text += line.slice(position, end);
    position = end;
  }
  return { fresh, inside, text };
}

function codeSpanEnd(line: string, start: number): number {
  const length = runLength(line, start);
  let index = line.indexOf(BACKTICK, start + length);
  while (index !== -1) {
    const size = runLength(line, index);
    if (size === length) return index + size;
    index = line.indexOf(BACKTICK, index + size);
  }
  return start + length;
}

function runLength(line: string, start: number): number {
  let end = start;
  while (line[end] === BACKTICK) end++;
  return end - start;
}

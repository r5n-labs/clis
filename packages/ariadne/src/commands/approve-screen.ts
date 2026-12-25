import { color } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import type { PresenceMethod } from "../services/presence/types";
import { wrap } from "./install-render";

export type ScreenRow = { label: string; text: string };
export type DecisionScreen = {
  heading: string;
  task: { id: string; title: string } | null;
  rows: readonly ScreenRow[];
  question: string;
};
export type ScreenEnding = PresenceMethod | "signature";

const INDENT = "  ";
const LABEL_GAP = 2;
const DEFAULT_COLUMNS = 80;
const MAX_COLUMNS = 100;
const MIN_TEXT_WIDTH = 20;
const TAB = "  ";
const TICK = "✓";
const ENDINGS: Record<ScreenEnding, (question: string) => string> = {
  key: () => `${color.bold("Touch your security key once to confirm.")}\n`,
  signature: () => `${color.bold("Touch your security key once to sign the decision.")}\n`,
  terminal: (question) => `${color.bold(question)} [y/N] `,
  "touch-id": () => `${color.bold("Confirm with Touch ID.")}\n`,
};

export function screenText({ heading, question, rows, task }: DecisionScreen, ending: ScreenEnding): string {
  const width = Math.min(process.stderr.columns || DEFAULT_COLUMNS, MAX_COLUMNS) - INDENT.length;
  const subject = task === null ? [] : subjectLines(task, width);
  const lines = ["", color.bold(color.cyan(heading)), ...subject, "", ...rowLines(rows, width), ""];
  return `${lines.join("\n")}\n${INDENT}${ENDINGS[ending](question)}`;
}

export function recordedText(done: string, details: readonly string[] = []): string {
  return [`${color.green(TICK)} ${done}`, ...details.map((detail) => color.dim(`${INDENT}${detail}`))].join("\n");
}

function subjectLines({ id, title }: { id: string; title: string }, width: number): string[] {
  const named = visibleLines(title.replace(/\s+/g, " "), width).map((line) => color.bold(line));
  return [...named, ...visibleLines(id, width).map((line) => color.dim(line))].map((line) => `${INDENT}${line}`);
}

function rowLines(rows: readonly ScreenRow[], width: number): string[] {
  const labelWidth = Math.max(...rows.map(({ label }) => label.length)) + LABEL_GAP;
  const texts = rows.map(({ text }) => visibleLines(text, Math.max(width - labelWidth, MIN_TEXT_WIDTH)));
  const apart = texts.some((lines) => lines.length > 1);
  return rows.flatMap(({ label }, row) => [
    ...(apart && row > 0 ? [""] : []),
    ...(texts[row] ?? []).map((line, index) => {
      const margin = (index === 0 ? label : "").padEnd(labelWidth);
      return `${INDENT}${color.dim(margin)}${line}`.trimEnd();
    }),
  ]);
}

function visibleLines(text: string, width: number): string[] {
  return escapeHidden(text)
    .replaceAll("\t", TAB)
    .split("\n")
    .flatMap((paragraph) => (paragraph.trim() === "" ? [""] : wrap(paragraph, width)))
    .flatMap((line) => breakLongWord(line, width));
}

function breakLongWord(line: string, width: number): string[] {
  if (Bun.stringWidth(line) <= width) return [line];
  const parts: string[] = [];
  let part = "";
  for (const character of line) {
    if (part !== "" && Bun.stringWidth(part + character) > width) {
      parts.push(part);
      part = "";
    }
    part += character;
  }
  return [...parts, part];
}

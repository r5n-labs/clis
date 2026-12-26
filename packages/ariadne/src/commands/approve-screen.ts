import { color } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import type { PresenceMethod } from "../services/presence/types";
import { wrap } from "./install-render";

export type ScreenRow = { label: string; text: string };
export type ScreenSection = { heading: string; task: { id: string; title: string } | null; rows: readonly ScreenRow[] };
export type DecisionScreen = { question: string; sections: readonly ScreenSection[] };
export type ScreenEnding = { method: PresenceMethod; decisions: number; signatures: number; challenge: boolean };

const INDENT = "  ";
const LABEL_GAP = 2;
const DEFAULT_COLUMNS = 80;
const MAX_COLUMNS = 100;
const MIN_TEXT_WIDTH = 20;
const TAB = "  ";
const TICK = "✓";

export function screenText({ question, sections }: DecisionScreen, ending: ScreenEnding): string {
  const width = Math.min(process.stderr.columns || DEFAULT_COLUMNS, MAX_COLUMNS) - INDENT.length;
  const lines = sections.flatMap((section, index) => {
    const position = sections.length === 1 ? "" : `${index + 1} of ${sections.length}: `;
    return sectionLines(section, position, width);
  });
  return `${[...lines, ""].join("\n")}\n${INDENT}${endingText(question, ending)}`;
}

export function recordedText(done: string, details: readonly string[] = []): string {
  return [`${color.green(TICK)} ${done}`, ...details.map((detail) => color.dim(`${INDENT}${detail}`))].join("\n");
}

function sectionLines({ heading, rows, task }: ScreenSection, position: string, width: number): string[] {
  const subject = task === null ? [] : subjectLines(task, width);
  return ["", color.bold(color.cyan(`${position}${heading}`)), ...subject, "", ...rowLines(rows, width)];
}

function endingText(question: string, ending: ScreenEnding): string {
  switch (ending.method) {
    case "terminal":
      return `${color.bold(`${question}${touchesAfterKeyPress(ending.signatures)}`)} [y/N] `;
    case "touch-id":
      return `${color.bold(`Confirm${these(ending.decisions)} with Touch ID${touchesAfterTouchId(ending.signatures)}.`)}\n`;
    case "key":
      return `${color.bold(`Touch your security key ${keyTouches(ending)}.`)}\n`;
  }
}

function keyTouches({ challenge, decisions, signatures }: ScreenEnding): string {
  if (signatures === 0) return `once to confirm${these(decisions)}`;
  if (!challenge) {
    return signatures === 1 ? "once to sign the decision" : `${signatures} times, once to sign each decision`;
  }
  const signing = signatures === 1 ? "once to sign one decision" : `once for each of ${signatures} signatures`;
  return `${signatures + 1} times: once to confirm${these(decisions)}, then ${signing}`;
}

function touchesAfterKeyPress(signatures: number): string {
  return signatures === 0 ? "" : ` Then touch your security key ${times(signatures)} to sign.`;
}

function touchesAfterTouchId(signatures: number): string {
  return signatures === 0 ? "" : `, then touch your security key ${times(signatures)} to sign`;
}

function times(count: number): string {
  return count === 1 ? "once" : `${count} times`;
}

function these(decisions: number): string {
  return decisions === 1 ? "" : ` these ${decisions} decisions`;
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

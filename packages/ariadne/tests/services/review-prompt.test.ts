import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import { parseContract } from "../../src/domain/contract";
import { type PersonAnswer, reviewPrompt } from "../../src/services/review/prompt";
import { contractText } from "../helpers/tasks";

const MAX_PROMPT_BYTES = 120_000;
const MIN_DIFF_BYTES = 20_000;
const MANY_FILES = 24_000;
const DIFF_LINE = "+a line of the change\n";
const MAX_ANSWER_PAIRS = 10;
const MAX_ANSWER_BYTES = 1_000;
const MAX_ANSWERS_SECTION_BYTES = 20_000;
const PAIRS_GIVEN = 12;
const WIDE_CHARACTERS = 1_000;
const LABEL_WIDTH = 2;
const ANSWERS_HEADING = "## People's answers";

const TEXT = contractText({
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
  scope: ["src/**"],
  title: "Generate files",
});

function prompt(changedFiles: readonly string[], contract = TEXT, answers: readonly PersonAnswer[] = []): string {
  return reviewPrompt({
    answers,
    base: "0123456789abcdef",
    changedFiles,
    contract: parseContract("generate-files", TEXT, DEFAULT_CONFIG),
    contractPath: ".ari/tasks/generate-files.md",
    contractText: contract,
    diff: DIFF_LINE.repeat(MAX_PROMPT_BYTES / DIFF_LINE.length),
    stage: "implement",
  }).prompt;
}

function label(kind: string, index: number): string {
  return `${kind}-${String(index + 1).padStart(LABEL_WIDTH, "0")}:`;
}

function pairs(questionOf: (index: number) => string): PersonAnswer[] {
  return Array.from({ length: PAIRS_GIVEN }, (_, index) => ({
    answer: `${label("answer", index)}${"€".repeat(WIDE_CHARACTERS)}`,
    question: questionOf(index),
  }));
}

function answersOf(text: string): string {
  const start = text.indexOf(ANSWERS_HEADING);
  return start === -1 ? "" : text.slice(start, text.indexOf("\n\n## Files changed since", start));
}

function quotedAnswers(section: string): string[] {
  return section
    .split("Answer:\n")
    .slice(1)
    .map((rest) => (rest.split("\n")[0] ?? "").replace(/^> /, ""));
}

function diffOf(text: string): string {
  return text.slice(text.indexOf("## Diff"));
}

describe("the review prompt", () => {
  test("stays within its budget and keeps room for the diff when the change touches many files", () => {
    const files = Array.from({ length: MANY_FILES }, (_, index) => `src/generated/file-${index}.ts`);

    const text = prompt(files);

    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
    expect(Buffer.byteLength(diffOf(text))).toBeGreaterThan(MIN_DIFF_BYTES);
    expect(text).toContain("- src/generated/file-0.ts\n");
    expect(text).toMatch(/- … and \d+ more changed files; the diff and the copy show every one/);
    expect(text).not.toContain("truncated after -");
  });

  test("cuts a contract that would leave no room for the diff", () => {
    const text = prompt(["src/a.ts"], `${TEXT}${"A long paragraph of the contract.\n".repeat(5000)}`);

    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
    expect(Buffer.byteLength(diffOf(text))).toBeGreaterThan(MIN_DIFF_BYTES);
    expect(text).toContain("[contract cut after");
    expect(text).toContain("read .ari/tasks/generate-files.md in the copy]");
  });

  test("lists every file of an ordinary change", () => {
    expect(prompt(["src/a.ts", "src/b.ts"])).toContain("- src/a.ts\n- src/b.ts\n");
  });
});

describe("the people's answers in the review prompt", () => {
  test("keep the newest ten pairs and cut each answer to 1,000 bytes on a character boundary", () => {
    const given = pairs((index) => `${label("question", index)} which API?`);

    const section = answersOf(prompt(["src/a.ts"], TEXT, given));

    for (const index of [0, 1]) expect(section).not.toContain(label("question", index));
    for (const index of Array.from({ length: MAX_ANSWER_PAIRS }, (_, offset) => offset + 2)) {
      expect(section).toContain(label("question", index));
    }
    const answers = quotedAnswers(section);
    expect(answers).toHaveLength(MAX_ANSWER_PAIRS);
    for (const [offset, answer] of answers.entries()) {
      expect(Buffer.byteLength(answer)).toBeLessThanOrEqual(MAX_ANSWER_BYTES);
      expect(Buffer.byteLength(answer)).toBeGreaterThan(MAX_ANSWER_BYTES - Buffer.byteLength("€"));
      expect(answer).not.toContain("\uFFFD");
      expect(given[offset + 2]?.answer.startsWith(answer)).toBe(true);
    }
  });

  test("drop the oldest pairs first to keep the section within 20,000 bytes", () => {
    const given = pairs((index) => `${label("question", index)}${"é".repeat(WIDE_CHARACTERS * 2)}`);

    const section = answersOf(prompt(["src/a.ts"], TEXT, given));

    expect(Buffer.byteLength(section)).toBeLessThanOrEqual(MAX_ANSWERS_SECTION_BYTES);
    const kept = quotedAnswers(section);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(MAX_ANSWER_PAIRS);
    expect(section).toContain(label("question", PAIRS_GIVEN - 1));
    expect(section).not.toContain(label("question", PAIRS_GIVEN - MAX_ANSWER_PAIRS));
    expect(section).not.toContain("\uFFFD");
  });
});

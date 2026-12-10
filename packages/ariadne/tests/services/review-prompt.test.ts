import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import { parseContract } from "../../src/domain/contract";
import { reviewPrompt } from "../../src/services/review/prompt";
import { contractText } from "../helpers/tasks";

const MAX_PROMPT_BYTES = 120_000;
const MIN_DIFF_BYTES = 20_000;
const MANY_FILES = 24_000;
const DIFF_LINE = "+a line of the change\n";

const TEXT = contractText({
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
  scope: ["src/**"],
  title: "Generate files",
});

function prompt(changedFiles: readonly string[], contract = TEXT): string {
  return reviewPrompt({
    base: "0123456789abcdef",
    changedFiles,
    contract: parseContract("generate-files", TEXT, DEFAULT_CONFIG),
    contractPath: ".ari/tasks/generate-files.md",
    contractText: contract,
    diff: DIFF_LINE.repeat(MAX_PROMPT_BYTES / DIFF_LINE.length),
    stage: "implement",
  }).prompt;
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

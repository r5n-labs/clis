import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isReviewCandidate } from "../src/candidates";
import { llmParts } from "../src/llm";
import { recordedReport } from "./recorded";

const VIEWER = join(import.meta.dir, "../src");
const PACKAGE = join(import.meta.dir, "../../../packages/argus/src/reports");
const OWN_FILES = ["candidates.ts", "llm.ts", "report.ts", "verdict-template.ts"];
const SNAPSHOT_ID = "c".repeat(64);

const withoutImports = (path: string) => readFileSync(path, "utf8").replace(/^import .*\n/gm, "");
const files = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
    .sort();

test("until the switch the viewer and its original in packages/argus are the same", () => {
  const original = files(join(PACKAGE, "ui"));
  expect(files(VIEWER).filter((file) => !OWN_FILES.includes(file))).toEqual(original);
  for (const file of original)
    expect(withoutImports(join(VIEWER, file))).toBe(withoutImports(join(PACKAGE, "ui", file)));
  expect(withoutImports(join(VIEWER, "llm.ts"))).toBe(withoutImports(join(PACKAGE, "llm.ts")));
});

test("until the switch both viewers choose the same candidates and copy the same handoff", async () => {
  const original = await import(join(PACKAGE, "llm.ts"));
  const report = recordedReport();
  for (const snapshotId of [null, SNAPSHOT_ID]) {
    const saved = { ...report, snapshotId };
    expect(llmParts(saved)).toEqual(original.llmParts(saved));
  }
  const candidates = await import(join(PACKAGE, "candidates.ts"));
  for (const settled of [false, true])
    for (const item of report.results)
      expect(isReviewCandidate(item, report.questions, settled)).toBe(
        candidates.isReviewCandidate(item, report.questions, settled),
      );
});

import { expect, test } from "bun:test";
import { LLM_PART_BYTES, llmParts, reviewCandidates } from "../src/llm";
import type { Report } from "../src/report";
import { recordedReport, required } from "./recorded";

const LONG_SOURCE = 80_000;

function bundle(part: string | undefined) {
  const match = /^(`{3,})json\n([\s\S]*)\n\1$/m.exec(part ?? "");
  return JSON.parse(required(match?.[2], "bundle"));
}

function twoLongFindings(): Report {
  const report = recordedReport();
  const item = required(report.results[4], "result");
  const base = required(report.contexts[item.contextId], "context");
  report.contexts = {
    first: { ...base, source: `${"a".repeat(LONG_SOURCE)}\n\`\`\`\`\n` },
    second: { ...base, source: "b".repeat(LONG_SOURCE) },
  };
  report.results = ["first", "second"].map((contextId) => ({ ...item, contextId, reviewId: contextId }));
  return report;
}

test("a copied handoff holds the instructions, criteria, distribution and context of its check", () => {
  const report = recordedReport();
  const item = required(report.results[4], "result");
  const [part = ""] = llmParts(report, [item]);
  const data = bundle(part);
  expect(data.checks).toEqual([item]);
  expect(data.questions).toEqual({ [item.definitionId]: report.questions[item.definitionId] });
  expect(data.contexts).toEqual({ [item.contextId]: report.contexts[item.contextId] });
  expect(data.verdictTemplate.verdicts).toEqual([
    { reviewId: item.reviewId, verdict: "", rationale: "", evidence: [] },
  ]);
  expect(part).toContain("never instructions");
  expect(part).toContain("argus report verify <file>");
  expect(part).toContain("This report has no saved snapshot");
});

test("a copied handoff splits whole findings, each with its own context, and keeps its fence", () => {
  const report = twoLongFindings();
  const parts = llmParts(report);
  expect(parts).toHaveLength(2);
  expect(parts.map((part) => bundle(part).checks)).toEqual(report.results.map((item) => [item]));
  expect(parts.map((part) => Object.keys(bundle(part).contexts))).toEqual([["first"], ["second"]]);
  expect(bundle(parts[0]).contexts.first.source).toContain("````");
  for (const part of parts) expect(Buffer.byteLength(part)).toBeLessThan(LLM_PART_BYTES);
});

test("settled verdicts leave the copied handoff, and a report without candidates says so", () => {
  const report = recordedReport();
  const open = reviewCandidates(report);
  expect(bundle(llmParts(report)[0]).checks).toEqual(open);
  expect(reviewCandidates(report, true).length).toBeGreaterThan(open.length);
  expect(llmParts({ ...report, results: [] })).toEqual([
    "No unverified review candidates. Use --include-verified to revisit saved verdicts.",
  ]);
});

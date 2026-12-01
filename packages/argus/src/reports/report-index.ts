import type { Report } from "./report-data";

export function reportIndex(report: Report) {
  const { contexts: _contexts, questions: _questions, results, ...rest } = report;
  return { ...rest, results: results.map(({ instructions: _instructions, ...result }) => result) };
}

export type ReportIndex = ReturnType<typeof reportIndex>;

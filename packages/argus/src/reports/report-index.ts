import type { Report } from "./report-data";

export function reportIndex(report: Report) {
  const { contexts: _contexts, questions: _questions, results, ...rest } = report;
  return {
    ...rest,
    results: results.map(({ instructions: _instructions, contextReview, ...result }) => ({
      ...result,
      contextReview: {
        expanded: contextReview.expanded,
        note: contextReview.note,
        notes: contextReview.notes,
        unresolvedCount: contextReview.unresolved.reduce((count, entry) => count + entry.expressions.length, 0),
      },
    })),
  };
}

export type ReportIndex = ReturnType<typeof reportIndex>;

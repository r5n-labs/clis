import type { Report, Verdict } from "./report";

type Result = Report["results"][number];

function isSettled(verdict: Verdict | null | undefined): boolean {
  return !!verdict && verdict !== "uncertain";
}

export function isReviewCandidate(item: Result, questions: Report["questions"], includeVerified = false): boolean {
  const choice = item.evaluation?.answer.choice;
  const candidate =
    item.flagged ||
    item.status === "blocked" ||
    choice === "insufficient_context" ||
    item.initialEvaluation?.answer.choice === "insufficient_context" ||
    (!!choice && questions[item.definitionId]?.reviewQueues?.[choice] === "context");
  return candidate && (includeVerified || !isSettled(item.verification?.verdict));
}

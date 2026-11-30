import type { ReviewQueue } from "../domain/review-queue";
import type { Verdict } from "../verification/schema";
import { reviewQueue } from "./queues";
import type { Report } from "./report-data";

type Result = Report["results"][number];
export type CandidateEntry = {
  reviewId: string;
  queue: ReviewQueue;
  path: string;
  line: number;
  target: string;
  question: string;
  answer: string;
  confidence: number | null;
  verification: Verdict | null;
};

export function isSettled(verdict: Verdict | null | undefined): boolean {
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

export function candidateEntry(report: Report, item: Result): CandidateEntry {
  return {
    reviewId: item.reviewId,
    queue: reviewQueue(report, item),
    path: item.path,
    line: item.line,
    target: item.target,
    question: item.question,
    answer: item.evaluation?.answer.choice ?? item.status,
    confidence: item.evaluation?.answer.confidence ?? null,
    verification: item.verification?.verdict ?? null,
  };
}

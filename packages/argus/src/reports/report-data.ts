import type { Question } from "../domain/question";
import { planLabel, type ReviewContext, type ReviewPlan } from "../domain/review-plan";
import { contextFingerprint, fingerprint } from "../storage/fingerprints";
import type { Verification } from "../verification/schema";
import { REVIEW_PROTOCOL } from "./review-protocol";
import { selectCandidate } from "./selection";
import { verificationSummary } from "./verification-summary";

function ownContext(context: ReviewContext): ReviewContext {
  const { related, unresolved, notes } = context;
  return {
    ...context,
    related: related.map((entry) => ({ ...entry })),
    ...(unresolved && { unresolved: unresolved.map((gap) => ({ ...gap, expressions: [...gap.expressions] })) }),
    ...(notes && { notes: [...notes] }),
  };
}

type QuestionIds = { definitionId: string; reviewDefinitionId: string };

function questionIds(question: Question): QuestionIds {
  const { reviewQueues: _reviewQueues, ...definition } = question;
  return { definitionId: fingerprint(question), reviewDefinitionId: fingerprint(definition) };
}

export function reportData(plan: ReviewPlan, requests: number) {
  const contexts: Record<string, ReviewContext> = {};
  const questions: Record<string, Question> = {};
  const identities = new Map<Question, QuestionIds>();
  const results = plan.items.map((item) => {
    const contextId = contextFingerprint(item.context);
    contexts[contextId] ??= ownContext(item.context);
    const ids = identities.get(item.question) ?? questionIds(item.question);
    identities.set(item.question, ids);
    const { definitionId } = ids;
    questions[definitionId] ??= structuredClone(item.question);
    return {
      reviewId: fingerprint({
        protocol: REVIEW_PROTOCOL,
        input: item.inputHash,
        definitionId: ids.reviewDefinitionId,
        evaluation: item.evaluation ?? null,
      }),
      definitionId,
      instructions: item.apiQuestion.instructions,
      verification: null as Verification | null,
      path: item.target.path,
      line: item.target.line,
      target: `${item.target.owner}.${item.target.name}`,
      group: item.target.group,
      question: item.question.id,
      inputHash: item.inputHash,
      questionHash: item.questionHash,
      contextId,
      status: item.evaluation ? "checked" : item.blocked ? "blocked" : "pending",
      reason: item.blocked ?? null,
      contextReview: {
        expanded: item.expanded ?? false,
        note: item.contextNote ?? null,
        unresolved: item.context.unresolved ?? [],
        notes: item.context.notes ?? [],
      },
      ...selectCandidate(item.question, item.evaluation?.answer),
      evaluation: item.evaluation ?? null,
      initialEvaluation: item.evaluation ? null : (item.initialEvaluation ?? null),
    };
  });
  return {
    formatVersion: 2,
    snapshotId: null as string | null,
    verificationSummary: verificationSummary([]),
    root: plan.root,
    model: planLabel(plan),
    generatedAt: new Date().toISOString(),
    summary: {
      files: plan.files,
      targets: plan.targets,
      questions: results.length,
      checked: results.filter((item) => item.status === "checked").length,
      pending: results.filter((item) => item.status === "pending").length,
      blocked: results.filter((item) => item.status === "blocked").length,
      flagged: results.filter((item) => item.flagged).length,
      requests,
    },
    skipped: [...(plan.skipped ?? [])].sort((left, right) => left.path.localeCompare(right.path)),
    results,
    contexts,
    questions,
  };
}

export type Report = ReturnType<typeof reportData> & { verdictFile?: string };

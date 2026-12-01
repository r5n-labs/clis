import { Exit } from "@r5n/cli-core";
import { CACHE_VERSION } from "../constants";
import type { RequestBatch, ReviewPlan } from "../domain/review-plan";
import type { Evaluator } from "../providers/Evaluator";
import { questionKey } from "../providers/systemone/payload";
import { parseResponse } from "../providers/systemone/schemas";
import type { EvaluationStore } from "../storage/EvaluationStore";
import { type AnsweredRequest, RequestReceipts } from "../storage/RequestReceipts";

export const DEFAULT_CONCURRENCY = 8;
export const MAX_CONCURRENCY = 32;
type RunnerOptions = { keepRequestPayloads?: boolean };

export class ReviewRunner {
  private readonly receipts: RequestReceipts;

  constructor(
    private readonly store: EvaluationStore,
    private readonly client: Evaluator,
    private readonly concurrency = DEFAULT_CONCURRENCY,
    options: RunnerOptions = {},
  ) {
    if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY)
      throw new Exit(`--concurrency must be an integer between 1 and ${MAX_CONCURRENCY}`);
    this.receipts = new RequestReceipts(store.directory, options.keepRequestPayloads);
  }

  async run(
    plan: ReviewPlan,
    batches: RequestBatch[],
    progress: (completed: number, total: number) => void = () => {},
  ): Promise<void> {
    let completed = 0;
    let next = 0;
    let failure: { error: unknown } | undefined;
    const work = async () => {
      while (!failure) {
        const batch = batches[next++];
        if (!batch) return;
        try {
          const answered = await this.evaluateBatch(batch);
          this.saveEvaluations(batch, answered);
          this.receipts.saved(batch, answered);
          completed++;
          progress(completed, batches.length);
        } catch (error) {
          failure ??= { error };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, batches.length) }, work));
    if (failure) throw failure.error;
    if (plan.refresh) return plan.refresh();
    for (const item of plan.items) item.evaluation = this.store.find(item);
  }

  private async evaluateBatch(batch: RequestBatch): Promise<AnsweredRequest> {
    const recovered = this.receipts.recover(batch);
    if (recovered) return recovered;
    const startedAt = new Date().toISOString();
    this.receipts.started(batch, startedAt);
    const started = performance.now();
    const response = parseResponse(await this.client.evaluate(batch.payload), batch.payload);
    const answered = { response, startedAt, durationMs: Math.round(performance.now() - started), recovered: false };
    this.receipts.answered(batch, answered);
    return answered;
  }

  private saveEvaluations(batch: RequestBatch, { response, startedAt }: AnsweredRequest): void {
    const evaluations = batch.items.map((item, index) => {
      const answer = response.answers[questionKey(index)];
      if (!answer) throw new Error("Validated answer is missing");
      return {
        version: CACHE_VERSION,
        inputHash: item.inputHash,
        questionHash: item.questionHash,
        targetId: item.target.id,
        questionId: item.question.id,
        answer,
        model: response.model,
        evaluatedAt: startedAt,
        requestId: batch.id,
      };
    });
    this.store.saveBatch(evaluations);
  }
}

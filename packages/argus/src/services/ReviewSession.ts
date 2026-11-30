import type { ArgusConfig } from "../config/types";
import type { RequestBatch, ReviewPlan } from "../domain/review-plan";
import { RequestBatcher } from "./RequestBatcher";
import type { ReviewRunner } from "./ReviewRunner";

export const DEFAULT_FOLLOW_UP_LIMIT = 10;
type SessionOptions = { limit: number; followUpLimit: number };
type Progress = (completed: number, total: number) => void;

function isFollowUp(batch: RequestBatch): boolean {
  return batch.items.some((item) => item.expanded);
}

export function selectRequests(batches: RequestBatch[], options: SessionOptions): RequestBatch[] {
  const selected: RequestBatch[] = [];
  let followUps = 0;
  for (const batch of batches) {
    if (options.limit && selected.length >= options.limit) break;
    if (isFollowUp(batch)) {
      if (followUps >= options.followUpLimit) continue;
      followUps++;
    }
    selected.push(batch);
  }
  return selected;
}

export class ReviewSession {
  constructor(
    private readonly runner: ReviewRunner,
    private readonly batcher = new RequestBatcher(),
  ) {}

  async run(
    plan: ReviewPlan,
    config: ArgusConfig,
    options: SessionOptions,
    progress: Progress,
    pending: RequestBatch[] = this.batcher.batches(plan, config),
  ): Promise<RequestBatch[]> {
    const initial = selectRequests(pending, options);
    if (!initial.length) return pending;
    const initialFollowUps = initial.filter(isFollowUp).length;
    let completed = 0;
    await this.runner.run(plan, initial, (done) => {
      completed = done;
      progress(completed, initial.length);
    });
    const refreshed = this.batcher.batches(plan, config);
    if (options.limit && completed >= options.limit) return refreshed;
    const expanded = selectRequests(
      refreshed.filter((batch) => batch.items.every((item) => item.expanded)),
      { limit: options.limit ? options.limit - completed : 0, followUpLimit: options.followUpLimit - initialFollowUps },
    );
    if (!expanded.length) return refreshed;
    const offset = completed;
    const total = offset + expanded.length;
    progress(completed, total);
    await this.runner.run(plan, expanded, (done) => progress(offset + done, total));
    return this.batcher.batches(plan, config);
  }
}

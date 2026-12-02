import { Exit } from "@r5n/cli-core";
import type { ArgusConfig } from "../config/types";
import type { ApiPayload, RequestBatch, ReviewItem, ReviewPlan } from "../domain/review-plan";
import { resolveModel } from "../providers/models";
import { envelopeBytes, questionBytes, questionKey } from "../providers/systemone/payload";
import { contextFingerprint, endpointScope, fingerprint } from "../storage/fingerprints";

type BatchLimits = Pick<ArgusConfig, "maxQuestions" | "maxRequestBytes">;
type PendingGroup = { items: ReviewItem[]; identities: Set<string> };

export class RequestBatcher {
  batches(plan: ReviewPlan, limits: BatchLimits): RequestBatch[] {
    const model = resolveModel(plan.model);
    const effectiveLimits = {
      maxQuestions: Math.min(limits.maxQuestions, model.maxQuestions),
      maxRequestBytes: Math.min(limits.maxRequestBytes, model.maxRequestBytes),
    };
    return this.groupPendingQuestions(plan.items).flatMap((items) =>
      this.splitGroup(model.id, items, effectiveLimits, plan.endpoint),
    );
  }

  private groupPendingQuestions(items: ReviewItem[]): ReviewItem[][] {
    const groups = new Map<string, PendingGroup>();
    for (const item of items) {
      if (item.evaluation || item.blocked) continue;
      const key = `${item.expanded ? "expanded" : "initial"}:${contextFingerprint(item.context)}`;
      const group = groups.get(key) ?? { items: [], identities: new Set<string>() };
      groups.set(key, group);
      const identity = `${item.inputHash}:${item.questionHash}`;
      if (group.identities.has(identity)) continue;
      group.identities.add(identity);
      group.items.push(item);
    }
    return [...groups.values()].map((group) => group.items);
  }

  private splitGroup(model: string, items: ReviewItem[], limits: BatchLimits, endpoint?: string): RequestBatch[] {
    const first = items[0];
    if (!first) return [];
    const envelope = envelopeBytes(model, first.context);
    const batches: RequestBatch[] = [];
    let current: ReviewItem[] = [];
    let bytes = envelope;
    for (const item of items) {
      const exceeds =
        current.length + 1 > limits.maxQuestions ||
        bytes + questionBytes(current.length, item.apiQuestion) > limits.maxRequestBytes;
      if (current.length && exceeds) {
        batches.push(this.batch(model, current, endpoint));
        current = [];
        bytes = envelope;
      }
      bytes += questionBytes(current.length, item.apiQuestion);
      current.push(item);
      if (bytes > limits.maxRequestBytes)
        throw new Exit(
          `Context too large: ${item.target.path} / ${item.question.id}`,
          "Narrow contextFiles or choose a smaller context mode; Argus never truncates source",
        );
    }
    if (current.length) batches.push(this.batch(model, current, endpoint));
    return batches;
  }

  private batch(model: string, items: ReviewItem[], endpoint?: string): RequestBatch {
    const first = items[0];
    if (!first) throw new Error("Cannot batch an empty request");
    const payload: ApiPayload = {
      model,
      state: first.context,
      questions: Object.fromEntries(items.map((item, index) => [questionKey(index), item.apiQuestion])),
    };
    let id: string | undefined;
    return {
      get id() {
        id ??= fingerprint({
          model,
          questions: payload.questions,
          state: contextFingerprint(first.context),
          ...endpointScope(endpoint),
        });
        return id;
      },
      items,
      payload,
    };
  }
}

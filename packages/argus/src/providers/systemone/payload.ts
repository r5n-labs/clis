import { jsonBytes } from "../../analysis/json-bytes";
import type { ApiQuestion } from "../../domain/question";
import type { ApiPayload, ReviewContext } from "../../domain/review-plan";
import { resolveModel } from "../models";

const QUESTION_KEY_PREFIX = "q";
const SEPARATOR = ",";
const envelopes = new WeakMap<ReviewContext, Map<string, number>>();
const questionBodies = new WeakMap<ApiQuestion, number>();

export function serialisePayload(payload: ApiPayload): string {
  return JSON.stringify({ ...payload, model: resolveModel(payload.model).requestModel });
}

export function questionKey(index: number): string {
  return `${QUESTION_KEY_PREFIX}${index}`;
}

export function envelopeBytes(model: string, state: ReviewContext): number {
  return envelopes
    .getOrInsertComputed(state, () => new Map())
    .getOrInsertComputed(model, () => Buffer.byteLength(serialisePayload({ model, state, questions: {} })));
}

export function questionBytes(index: number, question: ApiQuestion): number {
  const body = questionBodies.getOrInsertComputed(question, () => jsonBytes(question));
  return Buffer.byteLength(`${index ? SEPARATOR : ""}${JSON.stringify(questionKey(index))}:`) + body;
}

export function payloadBytes(model: string, state: ReviewContext, questions: readonly ApiQuestion[]): number {
  return questions.reduce(
    (bytes, question, index) => bytes + questionBytes(index, question),
    envelopeBytes(model, state),
  );
}

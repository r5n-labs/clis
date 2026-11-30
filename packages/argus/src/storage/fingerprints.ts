import { createHash } from "node:crypto";
import { CONTEXT_VERSION } from "../constants";
import type { Question } from "../domain/question";
import type { ReviewContext } from "../domain/review-plan";
import type { SourceTarget } from "../domain/source-target";
import { resolveModel } from "../providers/models";

const contextFingerprints = new WeakMap<ReviewContext, string>();

export function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    let encoded = "[";
    for (let index = 0; index < value.length; index++) encoded += `${index ? "," : ""}${canonical(value[index])}`;
    return `${encoded}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = value as Record<string, unknown>;
    let encoded = "{";
    for (const key of Object.keys(entries).sort())
      encoded += `${encoded.length > 1 ? "," : ""}${JSON.stringify(key)}:${canonical(entries[key])}`;
    return `${encoded}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("Cannot fingerprint undefined");
  return encoded;
}

export function checksum(source: string | Uint8Array): string {
  return createHash("sha256").update(source).digest("hex");
}
export function fingerprint(value: unknown): string {
  return checksum(canonical(value));
}

export function contextFingerprint(context: ReviewContext): string {
  const known = contextFingerprints.get(context);
  if (known) return known;
  const id = fingerprint(context);
  contextFingerprints.set(context, id);
  return id;
}

export function questionFingerprint(question: Question, model: string): string {
  return fingerprint({
    version: CONTEXT_VERSION,
    model: resolveModel(model).id,
    type: question.type,
    instructions: question.instructions,
    criteria: question.criteria,
    context: question.context,
  });
}

export function inputFingerprint(root: string, target: SourceTarget, context: ReviewContext): string {
  const input = canonical(context);
  if (!contextFingerprints.has(context)) contextFingerprints.set(context, checksum(input));
  return checksum(`{"input":${input},"root":${canonical(root)},"target":${canonical(target.id)}}`);
}

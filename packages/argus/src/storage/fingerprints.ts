import { createHash, type Hash } from "node:crypto";
import { CONTEXT_VERSION } from "../constants";
import type { Question } from "../domain/question";
import type { ReviewContext } from "../domain/review-plan";
import type { SourceTarget } from "../domain/source-target";
import { resolveModel } from "../providers/models";

const FLUSH_LENGTH = 65_536;
const contextFingerprints = new WeakMap<ReviewContext, string>();

type Write = (text: string) => void;
export type ContextIdentity = { contextId: string; inputHash: string };

function encode(value: unknown, write: Write): void {
  if (Array.isArray(value)) {
    write("[");
    for (let index = 0; index < value.length; index++) {
      if (index) write(",");
      encode(value[index], write);
    }
    write("]");
    return;
  }
  if (typeof value === "object" && value !== null) {
    const entries = value as Record<string, unknown>;
    let separator = "{";
    for (const key of Object.keys(entries).sort()) {
      write(`${separator}${JSON.stringify(key)}:`);
      separator = ",";
      encode(entries[key], write);
    }
    write(separator === "{" ? "{}" : "}");
    return;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("Cannot fingerprint undefined");
  write(encoded);
}

function stream(value: unknown, hashes: readonly Hash[]): void {
  let pending = "";
  const flush = () => {
    for (const hash of hashes) hash.update(pending);
    pending = "";
  };
  encode(value, (text) => {
    pending += text;
    if (pending.length >= FLUSH_LENGTH) flush();
  });
  flush();
}

export function checksum(source: string | Uint8Array): string {
  return createHash("sha256").update(source).digest("hex");
}

export function fingerprint(value: unknown): string {
  const hash = createHash("sha256");
  stream(value, [hash]);
  return hash.digest("hex");
}

export function contextFingerprint(context: ReviewContext): string {
  const known = contextFingerprints.get(context);
  if (known) return known;
  const id = fingerprint(context);
  contextFingerprints.set(context, id);
  return id;
}

export function contextIdentity(root: string, target: SourceTarget, context: ReviewContext): ContextIdentity {
  const contextHash = createHash("sha256");
  const inputHash = createHash("sha256").update('{"input":');
  stream(context, [contextHash, inputHash]);
  inputHash.update(`,"root":${JSON.stringify(root)},"target":${JSON.stringify(target.id)}}`);
  const contextId = contextHash.digest("hex");
  if (!contextFingerprints.has(context)) contextFingerprints.set(context, contextId);
  return { contextId, inputHash: inputHash.digest("hex") };
}

export function endpointScope(endpoint?: string): { endpoint?: string } {
  return endpoint ? { endpoint } : {};
}

export function questionFingerprint(question: Question, model: string, endpoint?: string): string {
  return fingerprint({
    version: CONTEXT_VERSION,
    model: resolveModel(model).id,
    ...endpointScope(endpoint),
    type: question.type,
    instructions: question.instructions,
    criteria: question.criteria,
    context: question.context,
  });
}

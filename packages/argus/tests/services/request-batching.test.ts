import { expect, test } from "bun:test";
import type { ApiQuestion } from "../../src/domain/question";
import type { ReviewItem } from "../../src/domain/review-plan";
import { payloadBytes, questionKey, serialisePayload } from "../../src/providers/systemone/payload";
import { RequestBatcher } from "../../src/services/RequestBatcher";
import { fixture } from "../helpers";

const QUESTION_COUNT = 9;
const MAX_QUESTIONS = 4;
const AMPLE_BYTES = 1_000_000;

function wireBytes(model: string, items: readonly ReviewItem[]): number {
  const first = items[0];
  if (!first) throw new Error("Cannot size an empty request");
  const questions = Object.fromEntries(items.map((item, index) => [questionKey(index), item.apiQuestion]));
  return Buffer.byteLength(serialisePayload({ model, state: first.context, questions }));
}

function referenceBatches(
  model: string,
  items: readonly ReviewItem[],
  limits: { maxQuestions: number; maxRequestBytes: number },
) {
  const batches: ReviewItem[][] = [];
  let current: ReviewItem[] = [];
  for (const item of items) {
    const candidate = [...current, item];
    const fits = candidate.length <= limits.maxQuestions && wireBytes(model, candidate) <= limits.maxRequestBytes;
    if (current.length && !fits) {
      batches.push(current);
      current = [item];
    } else current = candidate;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function sharedContextPlan() {
  const f = fixture();
  const [naming] = f.loaded.config.questions.methods;
  if (!naming) throw new Error("Missing naming question");
  f.loaded.config.questions.methods = Array.from({ length: QUESTION_COUNT }, (_, index) => ({
    ...naming,
    id: `naming-${index}`,
    instructions: `${naming.instructions} Variant ${index}: zażółć gęślą jaźń 🦊 ${"·".repeat(index * 40)}`,
  }));
  f.write("example.gd", 'func describe():\n    return "gęślą jaźń 🦊"\n');
  return { f, plan: await f.plan() };
}

test("incremental request sizes equal the serialised payload's UTF-8 byte length for every model alias", async () => {
  const { plan } = await sharedContextPlan();
  const [first] = plan.items;
  if (!first) throw new Error("Missing review item");
  const questions: ApiQuestion[] = plan.items.map((item) => item.apiQuestion);
  for (const model of ["jev-1.13.0", "clef", "@cf/cloudflare/clef"])
    for (let count = 1; count <= questions.length; count++)
      expect(payloadBytes(model, first.context, questions.slice(0, count))).toBe(
        wireBytes(model, plan.items.slice(0, count)),
      );
});

test("batches pack as many questions as the byte and question limits allow, matching full serialisation", async () => {
  const { plan } = await sharedContextPlan();
  const whole = new RequestBatcher().batches(plan, { maxQuestions: QUESTION_COUNT, maxRequestBytes: AMPLE_BYTES });
  expect(whole).toHaveLength(1);
  const model = whole[0]?.payload.model ?? "";
  const items = whole[0]?.items ?? [];
  for (const maxRequestBytes of [wireBytes(model, items.slice(0, 3)), wireBytes(model, items.slice(0, 3)) - 1]) {
    const limits = { maxQuestions: MAX_QUESTIONS, maxRequestBytes };
    const batches = new RequestBatcher().batches(plan, limits);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.map((batch) => batch.items.map((item) => item.question.id))).toEqual(
      referenceBatches(model, items, limits).map((batch) => batch.map((item) => item.question.id)),
    );
    for (const batch of batches) {
      expect(Buffer.byteLength(serialisePayload(batch.payload))).toBeLessThanOrEqual(maxRequestBytes);
      expect(batch.items.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    }
  }
  const counted = new RequestBatcher().batches(plan, { maxQuestions: MAX_QUESTIONS, maxRequestBytes: AMPLE_BYTES });
  expect(counted.map((batch) => batch.items.length)).toEqual([4, 4, 1]);
});

test("request IDs are stable for identical payloads and differ when the questions or evidence differ", async () => {
  const { f, plan } = await sharedContextPlan();
  const limits = { maxQuestions: MAX_QUESTIONS, maxRequestBytes: AMPLE_BYTES };
  const first = new RequestBatcher().batches(plan, limits).map((batch) => batch.id);
  expect(new RequestBatcher().batches(await f.plan(), limits).map((batch) => batch.id)).toEqual(first);
  expect(new Set(first).size).toBe(first.length);
  f.write("example.gd", 'func describe():\n    return "changed"\n');
  const changed = new RequestBatcher().batches(await f.plan(), limits).map((batch) => batch.id);
  expect(changed.some((id) => first.includes(id))).toBe(false);
});

test("request identities are computed once, and only for the requests that use them", async () => {
  const { plan } = await sharedContextPlan();
  const limits = { maxQuestions: MAX_QUESTIONS, maxRequestBytes: AMPLE_BYTES };
  let reads = 0;
  for (const item of plan.items) {
    const { instructions, ...rest } = item.apiQuestion;
    item.apiQuestion = Object.defineProperty({ ...rest }, "instructions", {
      enumerable: true,
      get: () => {
        reads++;
        return instructions;
      },
    }) as ApiQuestion;
  }
  const batches = new RequestBatcher().batches(plan, limits);
  expect(reads).toBe(QUESTION_COUNT);
  const [first] = batches;
  if (!first) throw new Error("Missing batch");
  const { id } = first;
  expect(id).toMatch(/^[a-f0-9]{64}$/);
  expect(first.id).toBe(id);
  expect(reads).toBe(QUESTION_COUNT + MAX_QUESTIONS);
  expect(new RequestBatcher().batches(plan, limits)[0]?.id).toBe(id);
});

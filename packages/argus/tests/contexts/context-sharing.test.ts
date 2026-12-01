import { expect, test } from "bun:test";
import type { ReferenceProvider } from "../../src/analysis/contracts";
import { createAnalysis } from "../../src/composition/analysis";
import { parseQuestion } from "../../src/config/validation";
import { ContextBuilder } from "../../src/contexts/ContextBuilder";
import type { ApiPayload, ReviewContext, ReviewPlan } from "../../src/domain/review-plan";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { ReviewPlanner } from "../../src/services/ReviewPlanner";
import { ReviewRunner } from "../../src/services/ReviewRunner";
import { ReviewSession } from "../../src/services/ReviewSession";
import { fixture, response } from "../helpers";

const QUESTION_IDS = ["first", "second", "third"];
const EXPANDED_METHODS = 40;
const DEPENDENCY_BYTES = 20_000;
const AMPLE_REQUEST_BYTES = 100_000;
const INITIAL_REQUEST_BYTES = 10_000;
const UNCOLLECTED_CONTEXTS = 8;

function sharedQuestion(id: string, settings: Record<string, unknown> = {}) {
  return parseQuestion({
    id,
    type: "choice",
    context: "class",
    instructions: "Check the method",
    criteria: { yes: "Fine", no: "Problem" },
    ...settings,
  });
}

function sharedQuestions() {
  return QUESTION_IDS.map((id) => sharedQuestion(id));
}

async function methodsProject(files: Record<string, string>) {
  const f = fixture();
  f.loaded.config.include = ["**/*.ts"];
  for (const [path, source] of Object.entries(files)) f.write(path, source);
  const analysis = createAnalysis();
  const project = await new ProjectScanner(analysis).scan(f.loaded);
  return { analysis, project, methods: project.targets.filter((target) => target.group === "methods") };
}

async function insufficient(payload: ApiPayload) {
  const result = response(payload);
  for (const answer of Object.values(result.answers)) {
    answer.choice = "insufficient_context";
    for (const key of Object.keys(answer.probabilities)) answer.probabilities[key] = key === answer.choice ? 1 : 0;
  }
  return result;
}

async function trackContexts(plan: () => Promise<ReviewPlan>) {
  const built: WeakRef<ReviewContext>[] = [];
  const build = ContextBuilder.prototype.build;
  ContextBuilder.prototype.build = function (...parameters) {
    const context = build.apply(this, parameters);
    built.push(new WeakRef(context));
    return context;
  };
  try {
    return { plan: await plan(), built };
  } finally {
    ContextBuilder.prototype.build = build;
  }
}

async function liveContexts(built: readonly WeakRef<ReviewContext>[]): Promise<number> {
  await Bun.sleep(0);
  Bun.gc(true);
  return built.filter((context) => context.deref()).length;
}

test("questions that need the same evidence share one context and select references once per target", async () => {
  const f = fixture();
  f.loaded.config.include = ["**/*.ts"];
  f.loaded.config.questions.methods = sharedQuestions();
  f.write("a.ts", "export function first() { return 1; }\nexport function second() { return first(); }\n");
  f.write("b.ts", "export function third() { return 3; }\n");
  const analysis = createAnalysis();
  const project = await new ProjectScanner(analysis).scan(f.loaded);
  const targets = project.targets.filter((target) => target.group === "methods");
  expect(targets.length).toBe(3);
  let selections = 0;
  const context = analysis.context.bind(analysis);
  analysis.context = (current, path) => {
    const capabilities = context(current, path);
    const references = capabilities.references;
    if (!references) return capabilities;
    const counted: ReferenceProvider = {
      usages: (target) => references.usages(target),
      select: (target, options) => {
        selections++;
        return references.select(target, options);
      },
    };
    return { ...capabilities, references: counted };
  };
  const plan = new ReviewPlanner(f.store).plan(project, f.loaded.config);
  expect(plan.items).toHaveLength(targets.length * QUESTION_IDS.length);
  for (const target of targets) {
    const contexts = plan.items.filter((item) => item.target === target).map((item) => item.context);
    expect(contexts).toHaveLength(QUESTION_IDS.length);
    expect(new Set(contexts).size).toBe(1);
  }
  expect(selections).toBe(targets.length);
});

test("files one question adds explicitly stay out of the next question's context", async () => {
  const { project, methods } = await methodsProject({
    "a.ts": "export function first() { return 1; }\n",
    "guide.ts": "export const guide = true;\n",
  });
  const [target] = methods;
  if (!target) throw new Error("Missing method");
  const builder = new ContextBuilder(project);
  const related = (id: string, settings?: Record<string, unknown>) =>
    builder.build(target, sharedQuestion(id, settings)).related.map((entry) => entry.path);
  expect(related("guided", { contextFiles: ["guide.ts"] })).toEqual(["guide.ts"]);
  expect(related("unguided")).toEqual([]);
});

test("a question is measured once and a file's tests are collected once, however many methods they apply to", async () => {
  const { analysis, project, methods } = await methodsProject({
    "a.ts":
      "export function first() { return 1; }\nexport function second() { return 2; }\nexport function third() { return 3; }\n",
  });
  analysis.context = () => ({
    references: { select: (target) => ({ source: target.source, related: new Map() }), usages: () => [] },
  });
  const { instructions, ...definition } = sharedQuestion("counted");
  let questionReads = 0;
  const question = Object.defineProperty({ ...definition, instructions }, "instructions", {
    enumerable: true,
    get: () => {
      questionReads++;
      return instructions;
    },
  });
  let targetReads = 0;
  const files = new Map(
    [...project.files].map(([path, file]) => [
      path,
      Object.defineProperty({ ...file }, "targets", {
        get: () => {
          targetReads++;
          return file.targets;
        },
      }),
    ]),
  );
  const builder = new ContextBuilder({ ...project, files });
  expect(methods).toHaveLength(3);
  for (const target of methods) builder.build(target, question);
  expect(questionReads).toBe(1);
  expect(targetReads).toBe(1);
});

test.each([
  ["replaced by their expansion", AMPLE_REQUEST_BYTES, true],
  ["expanded beyond the request limit", INITIAL_REQUEST_BYTES, false],
])("a plan keeps one context per method when contexts are %s", async (_name, requestBytes, expanded) => {
  const f = fixture();
  const calls = Array.from(
    { length: EXPANDED_METHODS },
    (_, index) => `func answer${index}():\n    return Counter.value()\n`,
  );
  f.write("owner.gd", calls.join("\n"));
  f.write("counter.gd", `class_name Counter\nstatic func value():\n    return "${"x".repeat(DEPENDENCY_BYTES)}"\n`);
  f.loaded.config.maxRequestBytes = requestBytes;
  const criteria = { yes: "Fine", insufficient_context: "Missing" };
  f.loaded.config.questions.methods = QUESTION_IDS.map((id) =>
    sharedQuestion(id, { context: "target", include: ["owner.gd"], criteria }),
  );
  const checks = EXPANDED_METHODS * QUESTION_IDS.length;
  const session = new ReviewSession(new ReviewRunner(f.store, { evaluate: insufficient }));
  await session.run(await f.plan(), f.loaded.config, { limit: 0, followUpLimit: 0 }, () => {});
  const { plan, built } = await trackContexts(() => f.plan());
  expect(plan.items.map((item) => item.expanded ?? false)).toEqual(Array(checks).fill(expanded));
  expect(new Set(plan.items.map((item) => item.context)).size).toBe(EXPANDED_METHODS);
  expect(built).toHaveLength(checks * 2);
  expect(await liveContexts(built)).toBeLessThanOrEqual(EXPANDED_METHODS + UNCOLLECTED_CONTEXTS);
  expect(plan.refresh).toBeDefined();
});

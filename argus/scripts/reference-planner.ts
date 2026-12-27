import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Case, type Entry, scanned, sections } from "./reference-contexts";
import { loadSource, type Query } from "./reference-kit";

type Evaluation = { answer: { choice: string } } & Record<string, unknown>;
type Item = {
  target: Entry;
  question: Entry & { criteria: Record<string, string> };
  apiQuestion: { instructions: string };
  context: unknown;
  inputHash: string;
  questionHash: string;
  evaluation?: Evaluation;
  initialEvaluation?: Evaluation;
  blocked?: string;
  expanded?: boolean;
  contextNote?: string;
};
type Plan = Record<string, unknown> & { items: Item[]; refresh: () => void };
type PlannerCase = Case & { cache: string; root: string | null; endpoint: string | null; only: string[] | null };
type Step = PlannerCase & { choices: string[]; quota: { limit: number; followUpLimit: number } };
type Payload = {
  model: string;
  state: { related: unknown[] };
  questions: Record<string, { criteria: Record<string, string> }>;
};

const MISSING = "insufficient_context";
const SHORT_HASH = 16;
const TURNS = 5;
const FIRST_OPEN_TURN = 3;
const ANSWERED_AT = "2026-01-02T03:04:05.678Z";
const ROUNDS = 2;
const EVALUATIONS = "evaluations";
const PENDING = "pending";
const JSON_INDENT = 2;

async function planner(entry: PlannerCase) {
  const { EvaluationStore } = await loadSource("storage/EvaluationStore.ts");
  const { ReviewPlanner } = await loadSource("services/ReviewPlanner.ts");
  const { loaded, project, changes } = await scanned(entry);
  project.targets.push(...changes);
  const config = { ...loaded.config, maxRequestBytes: entry.bytes };
  const scoped = entry.root === null ? project : { ...project, root: entry.root };
  const store = new EvaluationStore(entry.cache);
  const plan = (): Plan =>
    new ReviewPlanner(store, entry.endpoint ?? undefined).plan(scoped, config, entry.only ?? undefined);
  return { store, config, plan };
}

async function shownPlan(plan: Plan, detail: Case["detail"]): Promise<string[]> {
  const { checksum, contextFingerprint } = await loadSource("storage/fingerprints.ts");
  const short = (hash: string) => hash.slice(0, SHORT_HASH);
  const ids = plan.items.map((item) => contextFingerprint(item.context));
  const { root, model, endpoint, files, targets, skipped } = plan;
  const head = JSON.stringify([root, model, endpoint ?? null, files, targets, skipped, new Set(ids).size]);
  const items = plan.items.map((item, place) =>
    JSON.stringify([
      item.target.id,
      item.question.id,
      short(checksum(item.apiQuestion.instructions)),
      short(ids[place]),
      short(item.inputHash),
      short(item.questionHash),
      item.evaluation?.answer.choice ?? null,
      item.initialEvaluation?.answer.choice ?? null,
      item.blocked ?? null,
      !!item.expanded,
      item.contextNote ?? null,
    ]),
  );
  return detail === "contexts" ? [head, ...items] : [head, `${items.length} ${checksum(items.join("\n"))}`];
}

function answered(item: Item, choice: string): Evaluation {
  const choices = Object.keys(item.question.criteria);
  return {
    version: 1,
    inputHash: item.inputHash,
    questionHash: item.questionHash,
    targetId: item.target.id,
    questionId: item.question.id,
    answer: {
      type: "choice",
      choice,
      confidence: 1,
      probabilities: Object.fromEntries(choices.map((name) => [name, name === choice ? 1 : 0])),
    } as Evaluation["answer"],
    model: "jev-1.13.0",
    evaluatedAt: ANSWERED_AT,
    requestId: "request",
  };
}

function answers(plan: Plan, round: number, leaveOpen: boolean): Evaluation[] {
  return plan.items.flatMap((item, place) => {
    const turn = (place + round) % TURNS;
    if (item.evaluation || item.blocked || (leaveOpen && turn >= FIRST_OPEN_TURN)) return [];
    const [first = ""] = Object.keys(item.question.criteria);
    return [answered(item, turn === 0 && MISSING in item.question.criteria ? MISSING : first)];
  });
}

function cacheFiles(cache: string): [string, string][] {
  const inside = (folder: string) => readdirSync(join(cache, folder)).sort();
  const saved = inside(EVALUATIONS).flatMap((input) =>
    inside(join(EVALUATIONS, input)).map((name) => join(EVALUATIONS, input, name)),
  );
  const pending = inside(PENDING).map((name) => join(PENDING, name));
  return [...saved, ...pending].map((path) => [path, readFileSync(join(cache, path), "utf8")]);
}

export function response(payload: Payload, selected: string) {
  const entries = Object.entries(payload.questions).map(([key, { criteria }]) => {
    const choices = Object.keys(criteria);
    const choice = selected || choices[0];
    const probabilities = Object.fromEntries(choices.map((name) => [name, name === choice ? 1 : 0]));
    return [key, { type: "choice", choice, confidence: 1, probabilities }];
  });
  return {
    model: payload.model,
    answers: Object.fromEntries(entries),
    usage: { input_tokens: 100, output_tokens: 10 },
  };
}

export const plannerQueries: Record<string, Query> = {
  plans: () =>
    sections(async (entry: PlannerCase) => {
      const { store, plan } = await planner(entry);
      const running = plan();
      const lines = await shownPlan(running, entry.detail);
      const answerRound = async (asked: Plan, round: number) => {
        for (const evaluation of answers(asked, round, true)) store.save(evaluation);
        asked.refresh();
        lines.push(`round ${round}`, ...(await shownPlan(asked, entry.detail)));
      };
      for (let round = 0; round < ROUNDS; round++) await answerRound(running, round);
      const again = plan();
      lines.push("again", ...(await shownPlan(again, entry.detail)));
      await answerRound(again, ROUNDS);
      return lines;
    }),
  "planner-cache": () =>
    sections(async (entry: PlannerCase) => {
      const { store, plan } = await planner(entry);
      const running = plan();
      const [saved = [], ...later] = [0, 1, 1].map((round) => {
        const made = answers(running, round, false);
        for (const evaluation of made) store.save(evaluation);
        running.refresh();
        return made;
      });
      const pending = saved.filter((_, place) => place % 2 === 1);
      for (const { inputHash, questionHash } of pending)
        rmSync(join(entry.cache, EVALUATIONS, `${inputHash}`, `${questionHash}.json`));
      mkdirSync(join(entry.cache, PENDING), { recursive: true });
      writeFileSync(join(entry.cache, PENDING, "0.json"), `${JSON.stringify(pending, null, JSON_INDENT)}\n`);
      const files = cacheFiles(entry.cache);
      return [JSON.stringify(files), `${later.flat().length}`, ...(await shownPlan(plan(), entry.detail))];
    }),
  "planner-sessions": () =>
    sections(async (entry: { title: string; steps: Step[] }) => {
      const { checksum } = await loadSource("storage/fingerprints.ts");
      const { RequestBatcher } = await loadSource("services/RequestBatcher.ts");
      const { ReviewRunner } = await loadSource("services/ReviewRunner.ts");
      const { ReviewSession } = await loadSource("services/ReviewSession.ts");
      const { reviewCandidates } = await loadSource("reports/llm.ts");
      const { reviewQueue } = await loadSource("reports/queues.ts");
      const { reportData } = await loadSource("reports/report-data.ts");
      const lines: string[] = [];
      for (const [place, step] of entry.steps.entries()) {
        const { store, config, plan } = await planner(step);
        const running = plan();
        lines.push(`step ${place}`, ...(await shownPlan(running, step.detail)));
        const choices = [...step.choices];
        const client = {
          evaluate: async (payload: Payload) => {
            const { state, questions } = payload;
            const shown = [Object.keys(questions).length, state.related.length, checksum(JSON.stringify(payload))];
            lines.push(`asked ${JSON.stringify(shown)}`);
            return response(payload, choices.shift() ?? "");
          },
        };
        const session = new ReviewSession(new ReviewRunner(store, client, 1));
        const batches = new RequestBatcher().batches(running, config);
        const left = await session.run(running, config, step.quota, () => {}, batches);
        const report = reportData(running, left.length);
        const queues = reviewCandidates(report).map((result: unknown) => reviewQueue(report, result));
        lines.push(`left ${left.length} ${queues.join(" ")}`, ...(await shownPlan(running, step.detail)));
      }
      return lines;
    }),
};

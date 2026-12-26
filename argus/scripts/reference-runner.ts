import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eachCase, failure, inputFile, loadSource, outcome, type Query, tree } from "./reference-kit";
import { type Attempt, evaluator, virtualClock } from "./reference-models";

type Clock = ReturnType<typeof virtualClock>;
type Limits = { maxQuestions: number; maxRequestBytes: number };
type FollowUp = { context: number; inputHash: string };
type Question = { id: string; instructions: string; criteria: Record<string, string> };
type ItemShape = {
  target: { id: string; path: string };
  question: Question;
  context: number;
  inputHash: string;
  questionHash: string;
  answered?: boolean;
  blocked?: string;
  expanded?: boolean;
  followUp?: FollowUp;
};
type PlanShape = { root: string; model: string; endpoint?: string; contexts: unknown[]; items: ItemShape[] };
type Item = Omit<ItemShape, "context"> & { context: unknown; evaluation?: { answer: { choice: string } } };
type Plan = { items: Item[]; refresh?: () => void };
type Batch = { id: string; items: Item[]; payload: { model: string } };
type Receipt = { plan: PlanShape; keep: boolean; text: string | null; body: string };
type Run = {
  plan: PlanShape;
  limits: Limits;
  width: number;
  keep: boolean;
  retries: number;
  quota?: { limit: number; followUpLimit: number };
  answers: Attempt[][];
  kept: { place: number; body: string }[];
};
type Display = { tty: boolean; columns: number; model: string; total: number; updates: Update[]; stopped: boolean };
type Update = [number, number] | { reason: string; retry: number; retries: number; delayMs: number };

const FOLLOWED_CHOICE = "b";
const STARTED_AT = "2026-01-02T03:04:05.678Z";
const EARLIER_MS = 1234;
const AMPLE_LIMITS = { maxQuestions: 100, maxRequestBytes: 1_000_000 };

function planOf({ items, contexts, ...plan }: PlanShape): Plan & Record<string, unknown> {
  return {
    ...plan,
    items: items.map(({ answered, context, question, ...item }) => ({
      ...item,
      question,
      apiQuestion: { type: "choice", instructions: question.instructions, criteria: question.criteria },
      context: contexts[context],
      ...(answered ? { evaluation: { answer: { choice: "" } } } : {}),
    })),
  };
}

async function batchesOf(plan: Plan, limits: Limits): Promise<Batch[]> {
  const { RequestBatcher } = await loadSource("services/RequestBatcher.ts");
  return new RequestBatcher().batches(plan, limits);
}

function setTime(now: () => number): void {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(value?: number | string) {
      super(value ?? now());
    }
  } as DateConstructor;
  performance.now = now;
}

function states(cache: string): string {
  const requests = join(cache, "requests");
  const evaluations = join(cache, "evaluations");
  const receipts = existsSync(requests) ? readdirSync(requests).sort() : [];
  const saved = existsSync(evaluations)
    ? readdirSync(evaluations).flatMap((name) => readdirSync(join(evaluations, name)))
    : [];
  const statuses = receipts.map((name) => JSON.parse(readFileSync(join(requests, name), "utf8")).status[0]);
  return `${statuses.join("")} ${saved.length}`;
}

async function prepared(run: Run, cache: string, clock: Clock): Promise<() => Promise<string>> {
  const { EvaluationStore } = await loadSource("storage/EvaluationStore.ts");
  const { RequestReceipts } = await loadSource("storage/RequestReceipts.ts");
  const { RequestScheduler } = await loadSource("providers/RequestScheduler.ts");
  const { ReviewRunner } = await loadSource("services/ReviewRunner.ts");
  const { ReviewSession } = await loadSource("services/ReviewSession.ts");
  const store = new EvaluationStore(cache);
  const log: string[] = [];
  const say = (text: string) => log.push(`${clock.now()} ${text}`);
  const tries = run.answers.map(() => 0);
  const transport = async (_url: string, { body }: { body: string }) => {
    const place = Number(JSON.parse(body).state.path);
    const attempts = run.answers[place] ?? [];
    const attempt = attempts[tries[place]++] ?? attempts.at(-1);
    if (!attempt) throw new Error(`Nothing answers ${place}`);
    say(`send ${place}`);
    await clock.sleep(attempt.ms);
    if (attempt.fault) throw new Error("broken");
    const headers = attempt.retryAfter === undefined ? {} : { "Retry-After": attempt.retryAfter };
    return new Response(attempt.body, { status: attempt.status, headers });
  };
  const client = await evaluator("jev-1.13.0", { TYPESAFE_API_KEY: "test-key" }, transport, {
    retries: run.retries,
    scheduler: new RequestScheduler(clock),
    onRetry: (notice: unknown) => say(`retry ${JSON.stringify(notice)}`),
  });
  const plan = planOf(run.plan);
  const batches = await batchesOf(plan, run.limits);
  const receipts = new RequestReceipts(cache, run.keep);
  for (const { place, body } of run.kept)
    receipts.answered(batches[place], {
      response: JSON.parse(body),
      startedAt: STARTED_AT,
      durationMs: EARLIER_MS,
      recovered: false,
    });
  const find = (item: Item) => {
    item.evaluation = store.find(item);
  };
  const refresh = () => {
    for (const item of plan.items) {
      find(item);
      if (item.expanded || !item.followUp || item.evaluation?.answer.choice !== FOLLOWED_CHOICE) continue;
      item.context = run.plan.contexts[item.followUp.context];
      item.inputHash = item.followUp.inputHash;
      item.expanded = true;
      find(item);
    }
  };
  const runner = new ReviewRunner(store, client, run.width, { keepRequestPayloads: run.keep });
  const progress = (done: number, total: number) => say(`saved ${done}/${total} ${states(cache)}`);
  if (run.quota) plan.refresh = refresh;
  return async () => {
    try {
      const left = run.quota
        ? await new ReviewSession(runner).run(plan, run.limits, run.quota, progress, batches)
        : await runner.run(plan, batches, progress);
      say(`done ${left ? left.length : ""}`);
    } catch (error) {
      say(`fail ${failure(error)}`);
    }
    say(plan.items.map((item) => item.evaluation?.answer.choice ?? "-").join(""));
    return log.join("\n");
  };
}

async function display({ tty, columns, model, total, updates, stopped }: Display): Promise<string> {
  const { ReviewProgress } = await loadSource("reports/ReviewProgress.ts");
  let text = "";
  const output = {
    isTTY: tty,
    columns,
    write: (chunk: string) => {
      text += chunk;
      return true;
    },
  };
  const progress = new ReviewProgress(output);
  const track = progress.track({
    model,
    total,
    run: async (update: (completed: number, total?: number) => void) => {
      for (const step of updates) {
        if (Array.isArray(step)) update(...step);
        else progress.retry(step);
      }
      if (stopped) throw new Error("stopped");
    },
  });
  await track.catch(() => undefined);
  return JSON.stringify(text);
}

export const runnerQueries: Record<string, Query> = {
  "runner-batches": async () => {
    const lines: string[] = [];
    for (const { plan: shape, limits } of inputFile(0) as { plan: PlanShape; limits: Limits }[]) {
      const plan = planOf(shape);
      try {
        for (const { id, items, payload } of await batchesOf(plan, limits))
          lines.push(JSON.stringify([id, payload.model, items.map((item) => plan.items.indexOf(item))]));
        lines.push("end");
      } catch (error) {
        lines.push(failure(error));
      }
    }
    return lines.join("\n");
  },
  "runner-choices": async () => {
    const { selectRequests } = await loadSource("services/ReviewSession.ts");
    return eachCase(inputFile(0), ({ expanded, quota }: { expanded: boolean[][]; quota: Run["quota"] }) => {
      const batches = expanded.map((items, place) => ({ place, items: items.map((flag) => ({ expanded: flag })) }));
      return selectRequests(batches, quota).map((batch: { place: number }) => batch.place);
    });
  },
  "runner-receipts": async () => {
    const { RequestReceipts } = await loadSource("storage/RequestReceipts.ts");
    setTime(() => 0);
    const cases = inputFile(0) as Receipt[];
    const lines: string[] = [];
    for (const [place, { plan, keep, text, body }] of cases.entries()) {
      const cache = join(process.cwd(), "receipts", `${place}`);
      const [batch] = await batchesOf(planOf(plan), AMPLE_LIMITS);
      const receipts = new RequestReceipts(cache, keep);
      const path = receipts.path(batch);
      const show = () => lines.push(readFileSync(path, "utf8"));
      mkdirSync(dirname(path), { recursive: true });
      if (text !== null) writeFileSync(path, text.replaceAll("<id>", batch?.id ?? ""));
      lines.push(outcome(() => receipts.recover(batch) ?? null));
      const answered = { response: JSON.parse(body), startedAt: STARTED_AT, durationMs: EARLIER_MS, recovered: false };
      receipts.started(batch, STARTED_AT);
      show();
      receipts.answered(batch, answered);
      show();
      lines.push(outcome(() => receipts.recover(batch)));
      receipts.saved(batch, answered);
      show();
      receipts.saved(batch, { ...answered, durationMs: null, recovered: true });
      show();
    }
    return lines.join("\n");
  },
  "runner-runs": async () => {
    const clock = virtualClock(0);
    setTime(clock.now);
    const played: string[] = [];
    for (const [place, runs] of (inputFile(0) as Run[][]).entries()) {
      const cache = join(process.cwd(), "runs", `${place}`);
      mkdirSync(cache, { recursive: true });
      for (const run of runs) {
        const work = (await prepared(run, cache, clock))();
        await clock.drive(work);
        played.push(await work);
      }
      played.push(tree(cache));
    }
    return played.join("\n");
  },
  "runner-progress": async () => {
    const lines: string[] = [];
    for (const shown of inputFile(0) as Display[]) lines.push(await display(shown));
    return lines.join("\n");
  },
};

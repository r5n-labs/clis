import { join } from "node:path";
import { args } from "@r5n/cli-core";
import type { LoadedConfig } from "../config/types";
import { defineCommand } from "../define-command";
import type { RequestBatch, ReviewPlan } from "../domain/review-plan";
import { createEvaluator } from "../providers/create-evaluator";
import { DEFAULT_RETRIES, MAX_RETRIES } from "../providers/retries";
import { ReviewProgress } from "../reports/ReviewProgress";
import { reportData } from "../reports/report-data";
import { reportIndex } from "../reports/report-index";
import { runSummary } from "../reports/terminal";
import { RequestBatcher } from "../services/RequestBatcher";
import { DEFAULT_CONCURRENCY, MAX_CONCURRENCY, ReviewRunner } from "../services/ReviewRunner";
import { DEFAULT_FOLLOW_UP_LIMIT, ReviewSession, selectRequests } from "../services/ReviewSession";
import type { EvaluationStore } from "../storage/EvaluationStore";
import { runReportPath, saveRunReport } from "../storage/RunReports";
import { VerificationStore } from "../verification/VerificationStore";
import { integerBetween, nonNegativeInteger } from "./options";
import { reviewBase } from "./prompts";
import { loadReview, prepareReview, scopedArgs } from "./shared";

const BLOCKED_EXIT_CODE = 1;
const MIN_CONCURRENCY = 1;
const MIN_RETRIES = 0;

type RunSettings = {
  loaded: LoadedConfig;
  store: EvaluationStore;
  options: { limit: number; followUpLimit: number };
  concurrency: number;
  retries: number;
};

async function evaluatePending(
  plan: ReviewPlan,
  pending: RequestBatch[],
  settings: RunSettings,
): Promise<RequestBatch[]> {
  const { loaded, store, options, concurrency, retries } = settings;
  const total = selectRequests(pending, options).length;
  if (!total) return pending;
  const progress = new ReviewProgress();
  const client = createEvaluator(plan.model, { retries, onRetry: (notice) => progress.retry(notice) });
  const runner = new ReviewRunner(store, client, concurrency, {
    keepRequestPayloads: loaded.config.keepRequestPayloads,
  });
  let remaining = pending;
  await progress.track({
    model: plan.model,
    total,
    run: async (update) => {
      remaining = await new ReviewSession(runner).run(plan, loaded.config, options, update, pending);
    },
  });
  return remaining;
}

function reportPruning(pruned: string[], failures: string[], keep: number): void {
  if (pruned.length)
    console.error(`Pruned ${pruned.length} old run report${pruned.length === 1 ? "" : "s"} (keepRunReports: ${keep})`);
  for (const failure of failures) console.error(`Cannot prune old run report ${failure}`);
}

export const run = defineCommand({
  name: "run",
  description: "Evaluate only the questions missing from the cache",
  args: args({
    ...scopedArgs,
    limit: { type: "number", default: 0, description: "Maximum requests this run (0 means unlimited)" },
    concurrency: { type: "number", default: DEFAULT_CONCURRENCY, description: "Maximum simultaneous requests (1–32)" },
    retries: { type: "number", default: DEFAULT_RETRIES, description: "Retries per failed request (0–10)" },
    followUpLimit: {
      type: "number",
      default: DEFAULT_FOLLOW_UP_LIMIT,
      description: "Maximum expanded-context requests this run (0 disables them); also counts towards --limit",
    },
  }),
  json: true,
  prompts: true,
  examples: ["argus run --limit 5", "argus run --base HEAD --json", "argus run --only 'src/**' --limit 5"],
  run: async (ctx) => {
    const options = {
      limit: nonNegativeInteger(ctx.args.limit, "--limit"),
      followUpLimit: nonNegativeInteger(ctx.args.followUpLimit, "--follow-up-limit"),
    };
    const concurrency = integerBetween(ctx.args.concurrency, "--concurrency", MIN_CONCURRENCY, MAX_CONCURRENCY);
    const retries = integerBetween(ctx.args.retries, "--retries", MIN_RETRIES, MAX_RETRIES);
    const { loaded, store, only } = loadReview(ctx.args);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    const release = store.lock();
    try {
      const plan = await prepareReview(loaded, store, base, only);
      const pending = new RequestBatcher().batches(plan, loaded.config);
      const remaining = await evaluatePending(plan, pending, { loaded, store, options, concurrency, retries });
      const report = reportData(plan, remaining.length);
      new VerificationStore(loaded.root, join(loaded.stateDir, "verifications")).apply(report);
      const document = reportIndex(report);
      const keep = loaded.config.keepRunReports;
      const saved = saveRunReport(runReportPath(loaded.stateDir), document, keep);
      reportPruning(saved.pruned, saved.failures, keep);
      ctx.output.result({ ...document, reportPath: saved.path, prunedReports: saved.pruned.length }, () =>
        runSummary(report, { config: loaded.path, path: saved.path, base }),
      );
      return report.summary.blocked ? BLOCKED_EXIT_CODE : undefined;
    } finally {
      release();
    }
  },
});

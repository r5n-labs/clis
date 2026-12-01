import { join } from "node:path";
import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { createEvaluator } from "../providers/create-evaluator";
import { DEFAULT_RETRIES, MAX_RETRIES } from "../providers/retries";
import { ReviewProgress } from "../reports/ReviewProgress";
import { reportData } from "../reports/report-data";
import { reportIndex } from "../reports/report-index";
import { runSummary } from "../reports/terminal";
import { RequestBatcher } from "../services/RequestBatcher";
import { DEFAULT_CONCURRENCY, MAX_CONCURRENCY, ReviewRunner } from "../services/ReviewRunner";
import { DEFAULT_FOLLOW_UP_LIMIT, ReviewSession, selectRequests } from "../services/ReviewSession";
import { writeJson } from "../storage/EvaluationStore";
import { VerificationStore } from "../verification/VerificationStore";
import { integerBetween, nonNegativeInteger } from "./options";
import { reviewBase } from "./prompts";
import { loadReview, prepareReview, reviewArgs } from "./shared";

const BLOCKED_EXIT_CODE = 1;
const MIN_CONCURRENCY = 1;
const MIN_RETRIES = 0;

export const run = defineCommand({
  name: "run",
  description: "Evaluate only the questions missing from the cache",
  args: args({
    ...reviewArgs,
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
  examples: ["argus run --limit 5", "argus run --base HEAD --json"],
  run: async (ctx) => {
    const options = {
      limit: nonNegativeInteger(ctx.args.limit, "--limit"),
      followUpLimit: nonNegativeInteger(ctx.args.followUpLimit, "--follow-up-limit"),
    };
    const concurrency = integerBetween(ctx.args.concurrency, "--concurrency", MIN_CONCURRENCY, MAX_CONCURRENCY);
    const retries = integerBetween(ctx.args.retries, "--retries", MIN_RETRIES, MAX_RETRIES);
    const { loaded, store } = loadReview(ctx.args);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    const release = store.lock();
    try {
      const plan = await prepareReview(loaded, store, base);
      const batches = selectRequests(new RequestBatcher().batches(plan, loaded.config), options);
      if (batches.length) {
        const progress = new ReviewProgress();
        const client = createEvaluator(plan.model, { retries, onRetry: (notice) => progress.retry(notice) });
        await progress.track({
          model: plan.model,
          total: batches.length,
          run: (update) =>
            new ReviewSession(new ReviewRunner(store, client, concurrency)).run(plan, loaded.config, options, update),
        });
      }
      const remaining = new RequestBatcher().batches(plan, loaded.config).length;
      const report = reportData(plan, remaining);
      new VerificationStore(loaded.root, join(loaded.stateDir, "verifications")).apply(report);
      const reportPath = join(loaded.stateDir, "reports", `${new Date().toISOString().replaceAll(":", "-")}.json`);
      writeJson(reportPath, report);
      ctx.output.result({ ...reportIndex(report), reportPath }, () =>
        runSummary(report, { config: loaded.path, path: reportPath, base }),
      );
      return report.summary.blocked ? BLOCKED_EXIT_CODE : undefined;
    } finally {
      release();
    }
  },
});

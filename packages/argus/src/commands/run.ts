import { join } from "node:path";
import { args, type CommandContext, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { LoadedConfig } from "../config/types";
import { VERIFICATIONS_DIRECTORY } from "../constants";
import { type CliState, defineCommand } from "../define-command";
import type { RequestBatch, ReviewPlan } from "../domain/review-plan";
import { createEvaluator } from "../providers/create-evaluator";
import { DEFAULT_RETRIES, MAX_RETRIES } from "../providers/retries";
import { ReviewProgress } from "../reports/ReviewProgress";
import { type Report, reportData } from "../reports/report-data";
import { reportIndex } from "../reports/report-index";
import { runSummary, terminalReport } from "../reports/terminal";
import { RequestBatcher } from "../services/RequestBatcher";
import { DEFAULT_CONCURRENCY, MAX_CONCURRENCY, ReviewRunner } from "../services/ReviewRunner";
import { DEFAULT_FOLLOW_UP_LIMIT, ReviewSession, selectRequests } from "../services/ReviewSession";
import type { EvaluationStore } from "../storage/EvaluationStore";
import { runReportPath, saveRunReport } from "../storage/RunReports";
import { VerificationStore } from "../verification/VerificationStore";
import { integerBetween, nonNegativeInteger } from "./options";
import { reviewBase } from "./prompts";
import { loadReview, prepareReview, scopedArgs } from "./shared";

const MIN_CONCURRENCY = 1;
const MIN_RETRIES = 0;

const runArgs = args({
  ...scopedArgs,
  dryRun: {
    type: "boolean",
    default: false,
    description: "Only plan: list pending checks and the request count, with no model call, credentials or writes",
  },
  limit: { type: "number", default: 0, description: "Maximum requests this run (0 means unlimited)" },
  concurrency: { type: "number", default: DEFAULT_CONCURRENCY, description: "Maximum simultaneous requests (1–32)" },
  retries: { type: "number", default: DEFAULT_RETRIES, description: "Retries per failed request (0–10)" },
  followUpLimit: {
    type: "number",
    default: DEFAULT_FOLLOW_UP_LIMIT,
    description: "Maximum expanded-context requests this run (0 disables them); also counts towards --limit",
  },
});

type RunOptions = CommandContext<CliState, typeof runArgs>["args"];
type RunSettings = {
  loaded: LoadedConfig;
  store: EvaluationStore;
  options: { limit: number; followUpLimit: number };
  concurrency: number;
  retries: number;
};

function requestSettings(options: RunOptions): Pick<RunSettings, "options" | "concurrency" | "retries"> {
  return {
    options: {
      limit: nonNegativeInteger(options.limit, "--limit"),
      followUpLimit: nonNegativeInteger(options.followUpLimit, "--follow-up-limit"),
    },
    concurrency: integerBetween(options.concurrency, "--concurrency", MIN_CONCURRENCY, MAX_CONCURRENCY),
    retries: integerBetween(options.retries, "--retries", MIN_RETRIES, MAX_RETRIES),
  };
}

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

function exitCode(report: Report): number | undefined {
  return report.summary.blocked ? FAILURE_EXIT_CODE : undefined;
}

export const run = defineCommand({
  name: "run",
  description: "Evaluate the checks missing from the cache, or preview them with --dry-run",
  args: runArgs,
  json: true,
  prompts: true,
  examples: [
    "argus run --dry-run",
    "argus run --dry-run --base HEAD --json",
    "argus run --limit 5",
    "argus run --only 'src/**' --limit 5 --json",
  ],
  run: async (ctx) => {
    const settings = requestSettings(ctx.args);
    const { loaded, store, only } = loadReview(ctx.args);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    if (ctx.args.dryRun) {
      const plan = await prepareReview(loaded, store, base, only);
      const report = reportData(plan, new RequestBatcher().batches(plan, loaded.config).length);
      ctx.output.result(reportIndex(report), () => terminalReport(report, false));
      return exitCode(report);
    }
    const release = store.lock();
    try {
      const plan = await prepareReview(loaded, store, base, only);
      const pending = new RequestBatcher().batches(plan, loaded.config);
      const remaining = await evaluatePending(plan, pending, { loaded, store, ...settings });
      const report = reportData(plan, remaining.length);
      new VerificationStore(loaded.root, join(loaded.stateDir, VERIFICATIONS_DIRECTORY)).apply(report);
      const document = reportIndex(report);
      const keep = loaded.config.keepRunReports;
      const saved = saveRunReport(runReportPath(loaded.stateDir), document, keep);
      reportPruning(saved.pruned, saved.failures, keep);
      ctx.output.result({ ...document, reportPath: saved.path, prunedReports: saved.pruned.length }, () =>
        runSummary(report, { config: loaded.path, path: saved.path, base }),
      );
      return exitCode(report);
    } finally {
      release();
    }
  },
});

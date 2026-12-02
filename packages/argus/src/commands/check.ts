import { defineCommand } from "../define-command";
import { reportData } from "../reports/report-data";
import { reportIndex } from "../reports/report-index";
import { terminalReport } from "../reports/terminal";
import { RequestBatcher } from "../services/RequestBatcher";
import { reviewBase } from "./prompts";
import { loadReview, prepareReview, scopedArgs } from "./shared";

const BLOCKED_EXIT_CODE = 1;

export const check = defineCommand({
  name: "check",
  description: "Preview pending checks and request count without calling a model",
  args: scopedArgs,
  json: true,
  prompts: true,
  examples: ["argus check", "argus check --base HEAD --json", "argus check --only 'src/**'"],
  run: async (ctx) => {
    const { loaded, store, only } = loadReview(ctx.args);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    const plan = await prepareReview(loaded, store, base, only);
    const batches = new RequestBatcher().batches(plan, loaded.config);
    const report = reportData(plan, batches.length);
    ctx.output.result(reportIndex(report), () => terminalReport(report, false));
    return report.summary.blocked ? BLOCKED_EXIT_CODE : undefined;
  },
});

import { join } from "node:path";
import { args } from "@r5n/cli-core";
import { VERIFICATIONS_DIRECTORY } from "../../constants";
import { defineCommand } from "../../define-command";
import { reportData } from "../../reports/report-data";
import { reportIndex } from "../../reports/report-index";
import { snapshotSummary } from "../../reports/snapshot-summary";
import { RequestBatcher } from "../../services/RequestBatcher";
import { ReviewSnapshotStore } from "../../verification/ReviewSnapshotStore";
import { VerificationStore } from "../../verification/VerificationStore";
import { reviewBase } from "../prompts";
import { loadReview, prepareReview, scopedArgs } from "../shared";

const createArgs = args({
  ...scopedArgs,
  includeVerified: {
    type: "boolean",
    default: false,
    description: "Also put previously settled candidates in the verdict template that report export reads",
  },
});

export const reportCreate = defineCommand({
  name: "create",
  description: "Create or refresh the review snapshot and candidate verdict template",
  args: createArgs,
  json: true,
  prompts: true,
  examples: ["argus report create", "argus report create --base HEAD --json", "argus report create --include-verified"],
  run: async (ctx) => {
    const { loaded, store, only } = loadReview(ctx.args);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    const snapshots = new ReviewSnapshotStore(loaded);
    const files = snapshots.captureFiles();
    const plan = await prepareReview(loaded, store, base, only);
    const report = reportData(plan, new RequestBatcher().batches(plan, loaded.config).length);
    new VerificationStore(loaded.root, join(loaded.stateDir, VERIFICATIONS_DIRECTORY)).apply(report);
    snapshots.save(report, files);
    const template = snapshots.saveTemplate(report, ctx.args.includeVerified ? "all-candidates" : "candidates");
    console.error(`Verdict template: ${template}`);
    const snapshotPath = snapshots.location(report.snapshotId ?? "");
    ctx.output.result({ ...reportIndex(report), snapshotPath }, () =>
      snapshotSummary(report, {
        config: loaded.path,
        path: snapshotPath,
        base,
        includeVerified: ctx.args.includeVerified,
      }),
    );
  },
});

import { join } from "node:path";
import { args } from "@r5n/cli-core";
import { readJson } from "../config/loader";
import { defineCommand } from "../define-command";
import { reviewCandidates } from "../reports/llm";
import { reportData } from "../reports/report-data";
import { ReviewSnapshotStore } from "../verification/ReviewSnapshotStore";
import { VerificationStore } from "../verification/VerificationStore";
import { validateStringOptions } from "./options";
import { requireInteractive, reviewBase } from "./prompts";
import { loadReview, prepareReview, reviewArgs } from "./shared";
import { promptVerdictFile } from "./verdict-prompt";

export const verify = defineCommand({
  name: "verify",
  description: "Save external LLM verdicts against current source and question fingerprints",
  args: args({
    ...reviewArgs,
    import: { type: "string", description: "Import evidence-backed LLM verdicts from JSON" },
  }),
  json: true,
  prompts: true,
  examples: ["argus verify --import verdicts.json", "argus verify --import verdicts.json --json"],
  run: async (ctx) => {
    validateStringOptions(ctx.args, ["import"]);
    if (ctx.args.import === undefined) requireInteractive(ctx.interactive, "Use --import <verdicts.json>");
    const { loaded, store } = loadReview(ctx.args);
    const snapshots = new ReviewSnapshotStore(loaded);
    const path = ctx.args.import ?? (await promptVerdictFile(snapshots));
    const value = readJson(path);
    const base = await reviewBase(loaded, ctx.args.base, ctx.interactive);
    const release = store.lock();
    try {
      const plan = await prepareReview(loaded, store, base);
      const verifications = new VerificationStore(loaded.root, join(loaded.stateDir, "verifications"));
      const report = reportData(plan, 0);
      const imported = verifications.import(snapshots.resolve(value), report);
      verifications.apply(report);
      const remaining = reviewCandidates(report).length;
      const uncertain = report.verificationSummary.uncertain;
      ctx.output.result(
        { imported, remaining, uncertain },
        () => `Saved ${imported} verification verdicts · ${remaining} candidates remaining · ${uncertain} uncertain`,
      );
    } finally {
      release();
    }
  },
});

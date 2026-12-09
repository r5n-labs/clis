import { join } from "node:path";
import { canPrompt, positionals, UsageError } from "@r5n/cli-core";
import { readJson } from "../../config/loader";
import { VERIFICATIONS_DIRECTORY } from "../../constants";
import { defineCommand } from "../../define-command";
import { reviewCandidates } from "../../reports/llm";
import { reportData } from "../../reports/report-data";
import { ReviewSnapshotStore } from "../../verification/ReviewSnapshotStore";
import { VerificationStore } from "../../verification/VerificationStore";
import { requireInteractive, reviewBase } from "../prompts";
import { loadReview, prepareReview, reviewArgs } from "../shared";
import { promptVerdictFile } from "../verdict-prompt";

const VERIFY_USAGE = "Use argus report verify <verdicts.json>";

export const reportVerify = defineCommand({
  name: "verify",
  description: "Import reviewed verdicts against current source and question fingerprints",
  args: reviewArgs,
  positionals: positionals({
    file: { description: "Verdict JSON file (omit to choose a saved template in a terminal)" },
  }),
  json: true,
  prompts: true,
  examples: ["argus report verify verdicts.json", "argus report verify verdicts.json --base HEAD --json"],
  run: async (ctx) => {
    if (ctx.positionals.file !== undefined && !ctx.positionals.file.trim())
      throw new UsageError("The verdict file needs a path", VERIFY_USAGE);
    if (ctx.positionals.file === undefined) requireInteractive(ctx.interactive, VERIFY_USAGE);
    const { loaded, store } = loadReview(ctx.args);
    const snapshots = new ReviewSnapshotStore(loaded);
    const path = ctx.positionals.file ?? (await promptVerdictFile(snapshots));
    const value = readJson(path);
    const base = await reviewBase(loaded, ctx.args.base, canPrompt(ctx));
    const release = store.lock();
    try {
      const plan = await prepareReview(loaded, store, base);
      const verifications = new VerificationStore(loaded.root, join(loaded.stateDir, VERIFICATIONS_DIRECTORY));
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

import { join } from "node:path";
import { args, type CommandContext, UsageError } from "@r5n/cli-core";
import type { LoadedConfig } from "../../config/types";
import { type CliState, defineCommand } from "../../define-command";
import { llmSummary } from "../../reports/llm-summary";
import { ReviewCatalogue } from "../../reports/ReviewCatalogue";
import { type Report, reportData } from "../../reports/report-data";
import { reportIndex } from "../../reports/report-index";
import { snapshotSummary } from "../../reports/snapshot-summary";
import { RequestBatcher } from "../../services/RequestBatcher";
import { ReviewSnapshotStore, type TemplateSelection } from "../../verification/ReviewSnapshotStore";
import { VerificationStore } from "../../verification/VerificationStore";
import { validateStringOptions } from "../options";
import { reviewBase } from "../prompts";
import { loadReview, prepareReview, scopedArgs } from "../shared";
import { writeHtml } from "./shared";

const NO_CANDIDATES = "No unverified review candidates. Use --include-verified to revisit saved verdicts.";

const createArgs = args({
  ...scopedArgs,
  html: { type: "string", description: "Write the standalone HTML viewer to this unused path" },
  llm: { type: "boolean", default: false, description: "Print every part of the snapshot's LLM handoff" },
  summary: {
    type: "boolean",
    default: false,
    description: "With --llm, print candidate counts and the report batch commands instead of the evidence",
  },
  includeVerified: {
    type: "boolean",
    default: false,
    description: "Include previously settled candidates in LLM handoffs",
  },
});

type CreateContext = CommandContext<CliState, typeof createArgs>;
type CreateOptions = CreateContext["args"];
type PreparedReport = {
  report: Report;
  loaded: LoadedConfig;
  snapshots: ReviewSnapshotStore;
  files: Record<string, string>;
  base?: string;
};

export const reportCreate = defineCommand({
  name: "create",
  description: "Create or refresh the review snapshot and candidate verdict template",
  args: createArgs,
  json: true,
  prompts: true,
  examples: [
    "argus report create",
    "argus report create --json",
    "argus report create --llm --summary",
    "argus report create --html review.html",
  ],
  run: async (ctx) => {
    validateOptions(ctx.args, ctx.json);
    const prepared = await prepareReport(ctx.args, ctx.interactive);
    saveSnapshot(prepared, templateSelection(ctx.args));
    if (ctx.args.llm) {
      console.log(llmOutput(prepared, ctx.args));
      return;
    }
    if (ctx.args.html !== undefined) {
      console.log(`Report: ${await writeHtml(prepared.report, prepared.loaded.stateDir, ctx.args.html)}`);
      return;
    }
    const { report, loaded, snapshots, base } = prepared;
    const snapshotPath = snapshots.location(report.snapshotId ?? "");
    ctx.output.result({ ...reportIndex(report), snapshotPath }, () =>
      snapshotSummary(report, { config: loaded.path, path: snapshotPath, base }),
    );
  },
});

function validateOptions(options: CreateOptions, json: boolean): void {
  validateStringOptions(options, ["html"]);
  const wantsHtml = options.html !== undefined;
  if (json && wantsHtml) throw new UsageError("Choose either --json or --html");
  if (options.llm && (json || wantsHtml)) throw new UsageError("Choose one of --llm, --json or --html");
  if (options.includeVerified && !options.llm) throw new UsageError("--include-verified requires --llm");
  if (options.summary && !options.llm) throw new UsageError("--summary requires --llm");
}

async function prepareReport(options: CreateOptions, interactive: boolean): Promise<PreparedReport> {
  const { loaded, store, only } = loadReview(options);
  const base = await reviewBase(loaded, options.base, interactive);
  const snapshots = new ReviewSnapshotStore(loaded);
  const files = snapshots.captureFiles();
  const plan = await prepareReview(loaded, store, base, only);
  const report = reportData(plan, new RequestBatcher().batches(plan, loaded.config).length);
  new VerificationStore(loaded.root, join(loaded.stateDir, "verifications")).apply(report);
  return { report, loaded, snapshots, files, base };
}

function templateSelection(options: CreateOptions): TemplateSelection {
  if (options.html !== undefined) return "all-checks";
  return options.includeVerified ? "all-candidates" : "candidates";
}

function saveSnapshot({ report, snapshots, files }: PreparedReport, selection: TemplateSelection): void {
  snapshots.save(report, files);
  console.error(`Verdict template: ${snapshots.saveTemplate(report, selection)}`);
}

function llmOutput({ report, loaded, base }: PreparedReport, options: CreateOptions): string {
  const catalogue = new ReviewCatalogue(report, options.includeVerified);
  if (options.summary)
    return llmSummary(report, {
      candidates: catalogue.candidates(),
      batches: catalogue.batches().length,
      config: loaded.path,
      base,
      includeVerified: options.includeVerified,
    });
  const parts = catalogue.parts();
  return parts.length ? parts.join("\n\n") : NO_CANDIDATES;
}

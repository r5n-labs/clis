import { join } from "node:path";
import { args, type CommandContext, Exit, UsageError } from "@r5n/cli-core";
import type { LoadedConfig } from "../../config/types";
import { type CliState, defineCommand } from "../../define-command";
import { llmParts, reviewCandidates } from "../../reports/llm";
import { llmSummary } from "../../reports/llm-summary";
import { type Report, reportData } from "../../reports/report-data";
import { reportIndex } from "../../reports/report-index";
import { snapshotSummary } from "../../reports/snapshot-summary";
import { RequestBatcher } from "../../services/RequestBatcher";
import { ReviewSnapshotStore, type TemplateSelection } from "../../verification/ReviewSnapshotStore";
import { VerificationStore } from "../../verification/VerificationStore";
import { positiveInteger, validateStringOptions } from "../options";
import { reviewBase } from "../prompts";
import { loadReview, prepareReview, reviewArgs } from "../shared";
import { writeHtml } from "./shared";

const createArgs = args({
  ...reviewArgs,
  html: { type: "string", description: "Write the standalone HTML viewer to this unused path" },
  llm: { type: "boolean", default: false, description: "Print all parts of a copyable, evidence-rich LLM handoff" },
  batch: { type: "number", description: "Print only this LLM handoff part (starts at 1; default: all parts)" },
  summary: {
    type: "boolean",
    default: false,
    description: "Show LLM candidate counts and batch commands without evidence or saving a snapshot",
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
  files?: Record<string, string>;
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
    if (ctx.args.batch !== undefined) {
      const parts = llmParts(prepared.report, reviewCandidates(prepared.report, ctx.args.includeVerified));
      if (ctx.args.batch > parts.length) throw new Exit(`There are ${parts.length} handoff parts`);
    }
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
  if (options.batch !== undefined) positiveInteger(options.batch, "--batch");
  if (!options.llm && (options.batch !== undefined || options.includeVerified))
    throw new UsageError("--batch and --include-verified require --llm");
  if (options.summary && !options.llm) throw new UsageError("--summary requires --llm");
  if (options.summary && options.batch !== undefined) throw new UsageError("Choose either --summary or --batch");
}

async function prepareReport(options: CreateOptions, interactive: boolean): Promise<PreparedReport> {
  const { loaded, store } = loadReview(options);
  const base = await reviewBase(loaded, options.base, interactive);
  const snapshots = new ReviewSnapshotStore(loaded);
  const files = options.summary ? undefined : snapshots.captureFiles();
  const plan = await prepareReview(loaded, store, base);
  const report = reportData(plan, new RequestBatcher().batches(plan, loaded.config).length);
  new VerificationStore(loaded.root, join(loaded.stateDir, "verifications")).apply(report);
  return { report, loaded, snapshots, files, base };
}

function templateSelection(options: CreateOptions): TemplateSelection {
  if (options.html !== undefined) return "all-checks";
  return options.includeVerified ? "all-candidates" : "candidates";
}

function saveSnapshot({ report, snapshots, files }: PreparedReport, selection: TemplateSelection): void {
  if (!files) return;
  snapshots.save(report, files);
  console.error(`Verdict template: ${snapshots.saveTemplate(report, selection)}`);
}

function llmOutput({ report, loaded, base }: PreparedReport, options: CreateOptions): string {
  const candidates = reviewCandidates(report, options.includeVerified);
  const parts = llmParts(report, candidates);
  if (options.summary)
    return llmSummary(report, {
      candidates,
      batches: parts.length,
      config: loaded.path,
      base,
      includeVerified: options.includeVerified,
    });
  const output = options.batch === undefined ? parts.join("\n\n") : parts[options.batch - 1];
  if (!output) throw new Exit(`There are ${parts.length} handoff parts`);
  return output;
}

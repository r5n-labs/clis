import { args, color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { homeOf } from "../home";
import type { RecordedImage } from "../images";
import { formatFileSize } from "../providers";
import {
  applyPrune,
  imageRemover,
  type KeptImage,
  type KeptReason,
  type PrunePlan,
  type PruneResult,
  planPrune,
  pruneSummary,
  readServingImages,
  SLOT_LOG_MAX_AGE_DAYS,
  type SlotLog,
} from "../prune";

export type PrunedLog = Omit<SlotLog, "modifiedAt"> & { modifiedAt: string };

export type PruneReport = {
  images: RecordedImage[];
  kept: KeptImage[];
  logs: PrunedLog[];
  notes: string[];
  removed?: PruneResult;
};

const pruneArgs = args({
  yes: { alias: "y", default: false, description: "Remove what the dry run lists", type: "boolean" },
});

const KEPT_TEXT: Record<KeptReason, string> = {
  current: "the newest of its kind",
  previous: "the one before the newest",
  serving: "hydra serve starts guests from it",
  "serving-unknown": "the images hydra serve uses could not be read",
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DRY_RUN_NOTE = "Nothing was removed. Run hydra prune --yes to remove what is listed.";

export const prune = defineCommand({
  name: "prune",
  description: "List, or with --yes remove, the runner images and slot logs Hydra recorded and no longer needs",
  args: pruneArgs,
  json: true,
  examples: ["hydra prune", "hydra prune --json", "hydra prune --yes"],
  run: async (ctx) => {
    const home = homeOf(ctx.config);
    const now = Date.now();
    const plan = planPrune({ fleet: ctx.config.get("fleet")?.id, home, now, serving: readServingImages(home) });
    const listed = plan.images.length + plan.logs.length;
    if (!ctx.json) log.info(describePlan(plan, now));
    if (!ctx.args.yes) {
      if (!ctx.json && listed > 0) log.info(color.dim(DRY_RUN_NOTE));
      ctx.output.result(pruneReport(plan));
      return;
    }
    const result = await applyPrune(plan, imageRemover());
    if (!ctx.json && listed > 0) log.info(describeResult(result));
    ctx.output.result(pruneReport(plan, result));
    if (result.failed.length === 0) return;
    throw new Exit(
      `Could not prune ${result.failed.length} of ${listed} items`,
      "Each item above that could not be removed stays listed; fix its problem and run hydra prune --yes again",
    );
  },
});

function pruneReport(plan: PrunePlan, removed?: PruneResult): PruneReport {
  const logs = plan.logs.map((entry) => ({ ...entry, modifiedAt: new Date(entry.modifiedAt).toISOString() }));
  return { images: plan.images, kept: plan.kept, logs, notes: plan.notes, ...(removed ? { removed } : {}) };
}

function describePlan(plan: PrunePlan, now: number): string {
  const lines = [
    ...plan.images.map(
      ({ record }) =>
        `${color.bold("image")} ${record.reference} ${color.dim(`(${record.variant}, ${record.arch}, built ${record.builtAt})`)}`,
    ),
    ...plan.logs.map(
      (entry) =>
        `${color.bold("slot log")} ${entry.name} ${color.dim(`(${formatFileSize(entry.bytes)}, ${Math.floor((now - entry.modifiedAt) / MS_PER_DAY)} days old)`)}`,
    ),
  ];
  if (lines.length === 0) {
    lines.push(
      `Nothing to prune: no image beyond the two newest, no slot log older than ${SLOT_LOG_MAX_AGE_DAYS} days`,
    );
  }
  const kept = plan.kept.map(({ reason, record }) => color.dim(`keeps ${record.reference}: ${KEPT_TEXT[reason]}`));
  return [...lines, ...kept, ...plan.notes.map((note) => color.yellow(note))].join("\n");
}

function describeResult(result: PruneResult): string {
  const lines = [
    `Removed ${pruneSummary(result)}`,
    ...result.failed.map((failure) => color.yellow(`${failure.item}: ${failure.detail}`)),
  ];
  return lines.join("\n");
}

import { positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { requireInteractive } from "../prompts";
import { ReviewPrompts } from "./ReviewPrompts";
import { openSnapshot, selectedQueue, selectionArgs, snapshotArgs, writeHtml } from "./shared";

const BATCH_NUMBER = /^\d+$/;

export const reportBatch = defineCommand({
  name: "batch",
  description: "Print one self-contained batch from a saved snapshot",
  args: selectionArgs,
  positionals: positionals({
    number: { description: "Stable batch number, starting at 1 (omit to choose interactively)" },
  }),
  prompts: true,
  examples: ["argus report batch 1", "argus report batch 2 --queue findings --snapshot <snapshot-id>"],
  run: async (ctx) => {
    if (!ctx.positionals.number) requireInteractive(ctx.interactive, "Use argus report batch <number>");
    const queue = selectedQueue(ctx.args.queue);
    const { catalogue } = openSnapshot(ctx.args);
    const input = ctx.positionals.number ?? (await new ReviewPrompts(catalogue).batch(queue));
    const number = Number(input);
    if (!BATCH_NUMBER.test(input) || !Number.isSafeInteger(number) || number < 1)
      throw new UsageError("Batch number must be a positive integer");
    console.log(catalogue.part(number, queue));
  },
});

export const reportExport = defineCommand({
  name: "export",
  description: "Print the complete LLM handoff from a saved snapshot",
  args: selectionArgs,
  examples: ["argus report export --queue context"],
  run: async (ctx) => {
    const queue = selectedQueue(ctx.args.queue);
    const parts = openSnapshot(ctx.args).catalogue.parts(queue);
    console.log(parts.length ? parts.join("\n\n") : "No unverified review candidates in this selection.");
  },
});

export const reportHtml = defineCommand({
  name: "html",
  description: "Write a standalone HTML viewer for a saved snapshot",
  args: snapshotArgs,
  positionals: positionals({
    path: { description: "Unused output path (defaults to .argus/reports/<timestamp>.html)" },
  }),
  json: true,
  examples: ["argus report html", "argus report html review.html --snapshot <snapshot-id>"],
  run: async (ctx) => {
    const { loaded, report } = openSnapshot(ctx.args, "all-checks");
    const path = await writeHtml(report, loaded.stateDir, ctx.positionals.path);
    ctx.output.result({ path }, () => `Report: ${path}`);
  },
});

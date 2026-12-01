import { defineCommand } from "../../define-command";
import { requireInteractive } from "../prompts";
import { ReviewPrompts } from "./ReviewPrompts";
import { formatJson, idPositionals, openSnapshot, snapshotArgs } from "./shared";

export const reportShow = defineCommand({
  name: "show",
  description: "Show a saved check, its question and shared evidence IDs",
  args: snapshotArgs,
  positionals: idPositionals,
  json: true,
  prompts: true,
  examples: ["argus report show <review-id> --snapshot <snapshot-id>"],
  run: async (ctx) => {
    if (!ctx.positionals.id) requireInteractive(ctx.interactive, "Use argus report show <review-id>");
    const { catalogue } = openSnapshot(ctx.args);
    const id = ctx.positionals.id ?? (await new ReviewPrompts(catalogue).candidate());
    ctx.output.result(catalogue.show(id), formatJson);
  },
});

export const reportEvidence = defineCommand({
  name: "evidence",
  description: "Retrieve an exact source fragment from a saved snapshot",
  args: snapshotArgs,
  positionals: idPositionals,
  json: true,
  prompts: true,
  examples: ["argus report evidence <evidence-id> --snapshot <snapshot-id>"],
  run: async (ctx) => {
    if (!ctx.positionals.id) requireInteractive(ctx.interactive, "Use argus report evidence <evidence-id>");
    const { catalogue } = openSnapshot(ctx.args);
    const id = ctx.positionals.id ?? (await new ReviewPrompts(catalogue).evidence());
    ctx.output.result(catalogue.evidence(id), formatJson);
  },
});

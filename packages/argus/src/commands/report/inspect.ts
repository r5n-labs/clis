import { defineCommand } from "../../define-command";
import { requireInteractive } from "../prompts";
import { ReviewPrompts } from "./ReviewPrompts";
import { formatJson, idPositionals, openSnapshot, snapshotArgs } from "./shared";

export const reportShow = defineCommand({
  name: "show",
  description: "Show a saved check by review ID, or a saved source fragment by evidence ID",
  args: snapshotArgs,
  positionals: idPositionals,
  json: true,
  prompts: true,
  examples: [
    "argus report show <review-id> --snapshot <snapshot-id>",
    "argus report show <evidence-id> --snapshot <snapshot-id> --json",
  ],
  run: async (ctx) => {
    if (!ctx.positionals.id) requireInteractive(ctx.interactive, "Use argus report show <review-id or evidence-id>");
    const { catalogue } = openSnapshot(ctx.args);
    const id = ctx.positionals.id ?? (await new ReviewPrompts(catalogue).candidate());
    ctx.output.result(catalogue.lookup(id), formatJson);
  },
});

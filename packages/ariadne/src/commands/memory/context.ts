import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { escapeHidden } from "../../domain/visible-text";
import { contextDocument } from "../../services/documents";
import { projectRoot } from "../shared";

export const context = defineCommand({
  name: "context",
  tier: "advanced",
  description: "Print the context pack of a task within a token budget",
  args: args({
    budget: { description: "Token budget (default: context.budget from .ari/config.json)", type: "number" },
  }),
  positionals: positionals({ id: { description: "Task id (default: the active task of this worktree)" } }),
  json: true,
  examples: ["ari context", "ari context add-profile-inheritance --budget 2000", "ari context --json"],
  run: async (ctx) => {
    const pack = await contextDocument(await projectRoot(), { budget: ctx.args.budget, id: ctx.positionals.id });
    ctx.output.result(pack, ({ text }) => escapeHidden(text));
  },
});

import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { buildContext, renderContext } from "../../services/context";
import { repositoryRoot } from "../../services/repo";

export const context = defineCommand({
  name: "context",
  description: "Print the context pack of a task within a token budget",
  args: args({
    budget: { description: "Token budget (default: context.budget from .ari/config.json)", type: "number" },
  }),
  positionals: positionals({ id: { description: "Task id (default: the active task of this worktree)" } }),
  json: true,
  examples: ["ari context", "ari context add-profile-inheritance --budget 2000", "ari context --json"],
  run: async (ctx) => {
    const { budget } = ctx.args;
    if (budget !== undefined && (!Number.isInteger(budget) || budget <= 0)) {
      throw new UsageError(`--budget must be a positive whole number of tokens, got ${budget}`, "Pass --budget 6000");
    }
    const pack = await buildContext(await repositoryRoot(process.cwd()), { budget, id: ctx.positionals.id });
    ctx.output.result(pack, renderContext);
  },
});

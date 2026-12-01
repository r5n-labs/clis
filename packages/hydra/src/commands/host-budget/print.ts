import { args } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";

export const budgetArgs = args({
  budget: { description: "Read the host budget from this file", displayDefault: budgetPath(undefined), type: "string" },
});

const JSON_INDENT = 2;

export const hostBudgetPrint = defineCommand({
  name: "print",
  description: "Print the host budget with every default filled in",
  args: budgetArgs,
  json: true,
  examples: ["hydra host-budget print", "hydra host-budget print --budget /etc/hydra/host.json"],
  run: async (ctx) => {
    const budget = readBudgetOrExit(budgetPath(ctx.args.budget));
    ctx.output.result(budget, (document) => JSON.stringify(document, null, JSON_INDENT));
  },
});

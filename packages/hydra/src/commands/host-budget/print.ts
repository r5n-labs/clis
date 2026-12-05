import { defineCommand } from "../../define-command";
import { budgetArgs, budgetPath, readBudgetOrExit } from "../host/budget-file";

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

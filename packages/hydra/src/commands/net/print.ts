import { defineCommand } from "../../define-command";
import { anchorInputs, guestRanges, renderAnchor } from "../../net";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";
import { budgetArgs } from "../host-budget/print";

export const netPrint = defineCommand({
  name: "print",
  description: "Print the pf anchor rendered from the host budget and this host's interfaces",
  args: budgetArgs,
  run: async (ctx) => {
    const budget = readBudgetOrExit(budgetPath(ctx.args.budget));
    process.stdout.write(renderAnchor(anchorInputs(guestRanges(budget))).text);
  },
});

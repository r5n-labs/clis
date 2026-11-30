import { args, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";

export const budgetArgs = args({
  budget: { description: "Read the host budget from this file", displayDefault: budgetPath(undefined), type: "string" },
});

type PrintCtx = Ctx<typeof budgetArgs>;

export class HostBudgetPrintCommand extends BaseCommand {
  name = "print";
  description = "Print the host budget with every default filled in";
  args = budgetArgs;

  async execute(ctx: PrintCtx) {
    validateKnownArgs(ctx.args, budgetArgs, "Run 'hydra host-budget print --help' for supported options");
    const budget = readBudgetOrExit(budgetPath(ctx.args.budget));
    process.stdout.write(`${JSON.stringify(budget, null, 2)}\n`);
  }
}

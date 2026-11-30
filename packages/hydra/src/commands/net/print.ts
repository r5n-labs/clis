import { validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { anchorInputs, guestRanges, renderAnchor } from "../../net";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";
import { budgetArgs } from "../host-budget/print";

type PrintCtx = Ctx<typeof budgetArgs>;

export class NetPrintCommand extends BaseCommand {
  name = "print";
  description = "Print the pf anchor rendered from the host budget and this host's interfaces";
  args = budgetArgs;

  async execute(ctx: PrintCtx) {
    validateKnownArgs(ctx.args, budgetArgs, "Run 'hydra net print --help' for supported options");
    const budget = readBudgetOrExit(budgetPath(ctx.args.budget));
    process.stdout.write(renderAnchor(anchorInputs(guestRanges(budget))).text);
  }
}

import { BaseCommand } from "../../base-command";
import { HostBudgetCheckCommand } from "./check";
import { HostBudgetPrintCommand } from "./print";

export class HostBudgetCommand extends BaseCommand {
  name = "host-budget";
  description = "Print or check the host budget the host daemon admits guests against";

  init() {
    this.registerSubcommands([new HostBudgetPrintCommand(), new HostBudgetCheckCommand()]);
  }
}

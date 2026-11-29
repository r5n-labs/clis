import { BaseCommand } from "../../base-command";
import { AlertsSetCommand } from "./set";
import { AlertsTestCommand } from "./test";

export class AlertsCommand extends BaseCommand {
  name = "alerts";
  description = "Choose where Hydra sends alerts and test it";

  init() {
    this.registerSubcommands([new AlertsSetCommand(), new AlertsTestCommand()]);
  }
}

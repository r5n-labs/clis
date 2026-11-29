import { BaseCommand } from "../../base-command";
import { DriverCheckCommand } from "./check";
import { DriverListCommand } from "./list";

export class DriverCommand extends BaseCommand {
  name = "driver";
  description = "List slot drivers and check this host for them";

  init() {
    this.registerSubcommands([new DriverListCommand(), new DriverCheckCommand()]);
  }
}

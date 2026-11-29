import { BaseCommand } from "../../base-command";
import { PoolAddCommand } from "./add";
import { PoolRemoveCommand } from "./remove";
import { PoolSetCommand } from "./set";

export class PoolCommand extends BaseCommand {
  name = "pool";
  description = "Add, change and remove pools and their scale sets";

  init() {
    this.registerSubcommands([new PoolAddCommand(), new PoolSetCommand(), new PoolRemoveCommand()]);
  }
}

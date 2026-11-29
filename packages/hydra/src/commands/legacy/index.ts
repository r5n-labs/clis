import { BaseCommand } from "../../base-command";
import { LegacyDeregisterCommand } from "./deregister";
import { LegacyDrainCommand } from "./drain";
import { LegacyInventoryCommand } from "./inventory";
import { LegacyStopCommand } from "./stop";
import { LegacyWipeCommand } from "./wipe";

export class LegacyCommand extends BaseCommand {
  name = "legacy";
  description = "Drain, stop, deregister and wipe a 0.x fleet";

  init() {
    this.registerSubcommands([
      new LegacyInventoryCommand(),
      new LegacyDrainCommand(),
      new LegacyStopCommand(),
      new LegacyDeregisterCommand(),
      new LegacyWipeCommand(),
    ]);
  }
}

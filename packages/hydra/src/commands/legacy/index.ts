import { BaseCommand } from "../../base-command";
import { LegacyCleanupCommand } from "./cleanup";
import { LegacyCreateCommand } from "./create";
import { LegacyDeregisterCommand } from "./deregister";
import { LegacyDrainCommand } from "./drain";
import { LegacyHaltCommand } from "./halt";
import { LegacyInitCommand } from "./init";
import { LegacyInventoryCommand } from "./inventory";
import { LegacyLogsCommand } from "./logs";
import { LegacyProfileCommand } from "./profile";
import { LegacyReconcileCommand } from "./reconcile";
import { LegacyRemoveCommand } from "./remove";
import { LegacyStartCommand } from "./start";
import { LegacyStatusCommand } from "./status";
import { LegacyStopCommand } from "./stop";
import { LegacyUpdateCommand } from "./update";
import { LegacyWipeCommand } from "./wipe";

export class LegacyCommand extends BaseCommand {
  name = "legacy";
  description = "Run a 0.x fleet of profiles, or drain, stop, deregister and wipe it";

  init() {
    this.registerSubcommands([
      new LegacyInitCommand(),
      new LegacyCreateCommand(),
      new LegacyStartCommand(),
      new LegacyHaltCommand(),
      new LegacyStatusCommand(),
      new LegacyReconcileCommand(),
      new LegacyLogsCommand(),
      new LegacyCleanupCommand(),
      new LegacyUpdateCommand(),
      new LegacyRemoveCommand(),
      new LegacyProfileCommand(),
      new LegacyInventoryCommand(),
      new LegacyDrainCommand(),
      new LegacyStopCommand(),
      new LegacyDeregisterCommand(),
      new LegacyWipeCommand(),
    ]);
  }
}

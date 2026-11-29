import { BaseCommand } from "../../base-command";
import { GuardCheckCommand } from "./check";
import { GuardRecordCommand } from "./record";

export class GuardCommand extends BaseCommand {
  name = "guard";
  description = "Record the pools' runner groups and fork pull request policy, or compare them with the record";

  init() {
    this.registerSubcommands([new GuardRecordCommand(), new GuardCheckCommand()]);
  }
}

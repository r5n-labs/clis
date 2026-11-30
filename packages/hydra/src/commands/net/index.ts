import { BaseCommand } from "../../base-command";
import { NetPrintCommand } from "./print";
import { NetVerifyCommand } from "./verify";

export class NetCommand extends BaseCommand {
  name = "net";
  description = "Print the pf anchor that keeps guests off the host, or verify the one the host daemon loaded";

  init() {
    this.registerSubcommands([new NetPrintCommand(), new NetVerifyCommand()]);
  }
}

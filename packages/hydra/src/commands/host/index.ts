import { BaseCommand } from "../../base-command";
import { HostServeCommand } from "./serve";
import { HostStatusCommand } from "./status";

export class HostCommand extends BaseCommand {
  name = "host";
  description = "Run the host daemon that admits guests, or ask it for leases and live state";

  init() {
    this.registerSubcommands([new HostServeCommand(), new HostStatusCommand()]);
  }
}

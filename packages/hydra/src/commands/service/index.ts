import { BaseCommand } from "../../base-command";
import { ServicePrintCommand } from "./print";

export class ServiceCommand extends BaseCommand {
  name = "service";
  description =
    "Print the LaunchDaemons that run the host daemon and this fleet, or the root script that installs them";

  init() {
    this.registerSubcommands([new ServicePrintCommand()]);
  }
}

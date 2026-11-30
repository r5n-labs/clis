import { BaseCommand } from "../../base-command";
import { ToolchainPrintCommand } from "./print";
import { ToolchainVerifyCommand } from "./verify";

export class ToolchainCommand extends BaseCommand {
  name = "toolchain";
  description = "Print the pinned host toolchain and its root install script, or verify the installed one";

  init() {
    this.registerSubcommands([new ToolchainPrintCommand(), new ToolchainVerifyCommand()]);
  }
}

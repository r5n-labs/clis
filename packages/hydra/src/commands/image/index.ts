import { BaseCommand } from "../../base-command";
import { ImageBuildCommand } from "./build";

export class ImageCommand extends BaseCommand {
  name = "image";
  description = "Build the runner images that slot drivers start guests from";

  init() {
    this.registerSubcommands([new ImageBuildCommand()]);
  }
}

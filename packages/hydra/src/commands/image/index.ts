import { BaseCommand } from "../../base-command";
import { ImageBuildCommand } from "./build";
import { ImageListCommand } from "./list";
import { ImagePromoteCommand } from "./promote";

export class ImageCommand extends BaseCommand {
  name = "image";
  description = "Build, list and promote the images and goldens that slot drivers start guests from";

  init() {
    this.registerSubcommands([new ImageBuildCommand(), new ImageListCommand(), new ImagePromoteCommand()]);
  }
}

import { defineCommand } from "../../define-command";
import { imageBuild } from "./build";
import { imageList } from "./list";
import { imagePromote } from "./promote";

export const image = defineCommand({
  name: "image",
  description: "Build, list and promote the images and goldens that slot drivers start guests from",
  subcommands: [imageBuild, imageList, imagePromote],
});

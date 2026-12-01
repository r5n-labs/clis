import { defineCommand } from "../../../define-command";
import { profileDefault } from "./default";
import { profileList } from "./list";
import { profileRemove } from "./remove";

export const legacyProfile = defineCommand({
  name: "profile",
  description: "Manage profiles",
  subcommands: [profileList, profileRemove, profileDefault],
});

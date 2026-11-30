import { defineCommand } from "../../define-command";
import { poolAdd } from "./add";
import { poolRemove } from "./remove";
import { poolSet } from "./set";

export const pool = defineCommand({
  name: "pool",
  description: "Add, change and remove pools and their scale sets",
  subcommands: [poolAdd, poolSet, poolRemove],
});

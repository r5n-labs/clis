import { defineCommand } from "../../define-command";
import { stoneDelete } from "./delete";
import { stoneEdit } from "./edit";
import { stoneList } from "./list";
import { stoneMerge } from "./merge";
import { stoneShow } from "./show";

export const stone = defineCommand({
  name: "stone",
  description: "Manage version stones",
  subcommands: [stoneList, stoneShow, stoneDelete, stoneEdit, stoneMerge],
});

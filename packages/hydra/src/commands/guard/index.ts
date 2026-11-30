import { defineCommand } from "../../define-command";
import { guardCheck } from "./check";
import { guardRecord } from "./record";

export const guard = defineCommand({
  name: "guard",
  description: "Record the pools' runner groups and fork pull request policy, or compare them with the record",
  subcommands: [guardRecord, guardCheck],
});

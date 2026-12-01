import { defineCommand } from "../../define-command";
import { driverCheck } from "./check";
import { driverList } from "./list";

export const driver = defineCommand({
  name: "driver",
  description: "List slot drivers and check this host for them",
  subcommands: [driverList, driverCheck],
});

import { defineCommand } from "../../define-command";
import { alertsSet } from "./set";
import { alertsTest } from "./test";

export const alerts = defineCommand({
  name: "alerts",
  description: "Choose where Hydra sends alerts and test it",
  subcommands: [alertsSet, alertsTest],
});

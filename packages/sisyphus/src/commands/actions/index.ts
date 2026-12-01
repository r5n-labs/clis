import { defineCommand } from "../../define-command";
import { actionsInit } from "./init";
import { actionsReleasePr } from "./release-pr";

export const actions = defineCommand({
  name: "actions",
  description: "CI/CD integration",
  subcommands: [actionsInit, actionsReleasePr],
});

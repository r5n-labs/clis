import { defineCommand } from "../../define-command";
import { serviceInstall } from "./install";
import { servicePrint } from "./print";
import { serviceStatus } from "./status";
import { serviceUninstall } from "./uninstall";

export const service = defineCommand({
  name: "service",
  description: "Keep the supervisor running as a service of your account, so runners come back after a reboot",
  subcommands: [servicePrint, serviceInstall, serviceUninstall, serviceStatus],
});

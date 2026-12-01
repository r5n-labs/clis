import { defineCommand } from "../../define-command";
import { servicePrint } from "./print";

export const service = defineCommand({
  name: "service",
  description: "Print the LaunchDaemons that run the host daemon and this fleet, or the root script that installs them",
  subcommands: [servicePrint],
});

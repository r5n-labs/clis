import { defineCommand } from "../../define-command";
import { netPrint } from "./print";
import { netVerify } from "./verify";

export const net = defineCommand({
  name: "net",
  description: "Print the pf anchor that keeps guests off the host, or verify the one the host daemon loaded",
  subcommands: [netPrint, netVerify],
});

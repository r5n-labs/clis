import { defineCommand } from "../../define-command";
import { hostServe } from "./serve";
import { hostStatus } from "./status";

export const host = defineCommand({
  name: "host",
  description: "Run the host daemon that admits guests, or ask it for leases and live state",
  subcommands: [hostServe, hostStatus],
});

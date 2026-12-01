import { defineCommand } from "../../define-command";
import { toolchainPrint } from "./print";
import { toolchainVerify } from "./verify";

export const toolchain = defineCommand({
  name: "toolchain",
  description: "Print the pinned host toolchain and its root install script, or verify the installed one",
  subcommands: [toolchainPrint, toolchainVerify],
});

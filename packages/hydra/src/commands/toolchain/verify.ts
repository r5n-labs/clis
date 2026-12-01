import { Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { TOOLCHAIN_PREFIX } from "../../toolchain";
import { checkToolchain, toolchainFailure } from "./format";

export const toolchainVerify = defineCommand({
  name: "verify",
  description:
    "Check that every file and directory Hydra runs from is owned and writable only by root and matches its recorded checksum",
  run: async () => {
    const { findings, lines, report } = await checkToolchain();
    if (!report.installed) {
      throw new Exit(
        `No toolchain is installed in ${TOOLCHAIN_PREFIX}`,
        "Install it with the script from hydra toolchain print --script",
      );
    }
    log.info(lines.join("\n"));
    if (findings.length > 0) throw new Exit(toolchainFailure(findings), "Fix each path above, then verify again");
  },
});

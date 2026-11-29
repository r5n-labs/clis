import { Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { TOOLCHAIN_PREFIX } from "../../toolchain";
import { checkToolchain, toolchainFailure } from "./format";

export class ToolchainVerifyCommand extends BaseCommand {
  name = "verify";
  description =
    "Check that every file and directory Hydra runs from is owned and writable only by root and matches its recorded checksum";

  async execute(ctx: Ctx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra toolchain verify --help' for supported options");
    const { findings, lines, report } = await checkToolchain();
    if (!report.installed) {
      throw new Exit(
        `No toolchain is installed in ${TOOLCHAIN_PREFIX}`,
        "Install it with the script from hydra toolchain print --script",
      );
    }
    log.info(lines.join("\n"));
    if (findings.length > 0) throw new Exit(toolchainFailure(findings), "Fix each path above, then verify again");
  }
}

import { Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { TOOLCHAIN_PREFIX, type ToolchainReport } from "../../toolchain";
import { checkToolchain, toolchainFailure } from "./format";

export type ToolchainVerification = ToolchainReport & { ok: boolean; prefix: string };

export const toolchainVerify = defineCommand({
  name: "verify",
  description:
    "Check that every file and directory Hydra runs from is owned and writable only by root and matches its recorded checksum",
  json: true,
  examples: ["hydra toolchain verify", "hydra toolchain verify --json"],
  run: async (ctx) => {
    const { findings, lines, report } = await checkToolchain();
    const verification: ToolchainVerification = {
      ...report,
      findings,
      ok: report.installed && findings.length === 0,
      prefix: TOOLCHAIN_PREFIX,
    };
    if (!ctx.json && report.installed) log.info(lines.join("\n"));
    ctx.output.result(verification);
    if (!report.installed) {
      throw new Exit(
        `No toolchain is installed in ${TOOLCHAIN_PREFIX}`,
        "Install it with the script from hydra toolchain print --script",
      );
    }
    if (findings.length > 0) throw new Exit(toolchainFailure(findings), "Fix each path above, then verify again");
  },
});

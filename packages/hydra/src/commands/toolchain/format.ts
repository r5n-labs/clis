import { color } from "@r5n/cli-core";
import { installedServiceFindings } from "../../service";
import { TOOLCHAIN_PREFIX, type ToolchainFinding, type ToolchainReport, walkToolchain } from "../../toolchain";

export type ToolchainCheck = { findings: ToolchainFinding[]; lines: string[]; report: ToolchainReport };

export async function checkToolchain(): Promise<ToolchainCheck> {
  const report = await walkToolchain();
  const findings = report.installed ? [...report.findings, ...(await installedServiceFindings())] : [];
  return { findings, lines: toolchainLines(report, findings), report };
}

export function toolchainLines(report: ToolchainReport, findings: readonly ToolchainFinding[]): string[] {
  if (!report.installed) {
    return [
      `${color.bold("Toolchain")} ${color.dim(`not installed: ${report.manifest} is missing`)}`,
      color.dim("  Install it with the script from hydra toolchain print --script"),
    ];
  }
  const unreadable =
    report.unreadable.length === 0
      ? ""
      : `; ${report.unreadable.length} this account cannot read, so only their owners and modes were checked`;
  const summary = `${report.files} recorded files match their checksums${unreadable}`;
  if (findings.length === 0) {
    return [
      `${color.bold("Toolchain")} ${color.green("✓")} ${summary}; every path Hydra runs from is writable only by root`,
    ];
  }
  return [
    `${color.bold("Toolchain")} ${color.red(`${findings.length} problem${findings.length === 1 ? "" : "s"}`)} ${color.dim(`(${summary})`)}`,
    ...findings.flatMap((finding) => [
      `  ${color.red("✗")} ${finding.path} ${finding.detail}`,
      color.dim(`    ${finding.fix}`),
    ]),
  ];
}

export function toolchainFailure(findings: readonly ToolchainFinding[]): string {
  return `The toolchain in ${TOOLCHAIN_PREFIX} has ${findings.length} problem${findings.length === 1 ? "" : "s"}`;
}

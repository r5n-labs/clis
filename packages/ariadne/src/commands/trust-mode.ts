import { canPrompt } from "@r5n/cli-core";
import { readConfig } from "../services/store";
import { askToTrust, commandLines } from "../services/trust/guard";
import { removeTrustRecord, trustKey } from "../services/trust/record";
import {
  grantTrust,
  needsTrust,
  TRUST_ENVIRONMENT_VARIABLE,
  type TrustStatus,
  trustedByEnvironment,
  trustStatus,
} from "../services/trust/status";

type TrustAction = "none" | "trusted";
export type TrustReport = TrustStatus & { action: TrustAction; environment: boolean };
export type RevokeReport = { action: "revoked" | "none"; environment: boolean; root: string };
export type ShownTrust = { report: TrustReport; render: (report: TrustReport) => string; failed: boolean };

const DIGEST_CHARACTERS = 12;

export function revokeTrust(root: string): RevokeReport {
  const revoked = removeTrustRecord(root);
  return { action: revoked ? "revoked" : "none", environment: trustedByEnvironment(), root: trustKey(root) };
}

export async function showOrGrantTrust(root: string, options: { json: boolean; yes: boolean }): Promise<ShownTrust> {
  const config = readConfig(root);
  const environment = trustedByEnvironment();
  const before = trustStatus(root, config);
  const granted = needsTrust(before) && (options.yes || (await askInTerminal(options.json, before)));
  const status = granted ? grantTrust(root, config, before) : before;
  const report: TrustReport = { ...status, action: granted ? "trusted" : "none", environment };
  return { failed: needsTrust(status) && !environment, render: renderTrust, report };
}

export function renderRevoke(report: RevokeReport): string {
  const done =
    report.action === "revoked"
      ? `Revoked the trust record of ${report.root}`
      : `${report.root} had no trust record on this machine`;
  const environment = report.environment
    ? [`${TRUST_ENVIRONMENT_VARIABLE}=1 is still set, so ari runs the configured commands without a record`]
    : [];
  return [done, ...environment].join("\n");
}

async function askInTerminal(json: boolean, status: TrustStatus): Promise<boolean> {
  if (!canPrompt({ json })) return false;
  return askToTrust(status.root, status.commands);
}

function renderTrust(report: TrustReport): string {
  const lines = [`Trust for ${report.root}: ${stateText(report)}`, ...commandLines(report.commands)];
  const tail = [
    ...(report.action === "trusted" ? ["Trusted the commands above"] : []),
    ...(report.environment
      ? [`${TRUST_ENVIRONMENT_VARIABLE}=1 is set, so ari runs these commands without a record`]
      : []),
    ...(needsTrust(report)
      ? ["Review the commands above, then run 'ari approve --config --yes' or answer the prompt in a terminal"]
      : []),
  ];
  return [...lines, ...tail].join("\n");
}

function stateText(report: TrustReport): string {
  switch (report.state) {
    case "trusted":
      return `trusted since ${report.trustedAt} (configuration ${report.sha256.slice(0, DIGEST_CHARACTERS)})`;
    case "changed":
      return `not trusted: the commands changed since ${report.trustedAt}`;
    case "untrusted":
      return "not trusted";
    case "not-required":
      return "nothing to trust, the configuration starts no commands";
  }
}

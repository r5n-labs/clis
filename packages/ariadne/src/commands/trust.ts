import { args, canPrompt, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { readConfig } from "../services/store";
import { askToTrust, commandLines } from "../services/trust/guard";
import { removeTrustRecord } from "../services/trust/record";
import {
  grantTrust,
  needsTrust,
  TRUST_ENVIRONMENT_VARIABLE,
  type TrustStatus,
  trustedByEnvironment,
  trustStatus,
} from "../services/trust/status";
import { projectRoot } from "./shared";

type TrustAction = "none" | "trusted" | "revoked";
type TrustReport = TrustStatus & { action: TrustAction; environment: boolean };

const DIGEST_CHARACTERS = 12;

export const trust = defineCommand({
  args: args({
    revoke: { default: false, description: "Forget the trust record of this repository", type: "boolean" },
    yes: { alias: "y", default: false, description: "Trust the commands without asking", type: "boolean" },
  }),
  description: "Show, grant or revoke trust in the commands that .ari makes ari run",
  examples: ["ari trust", "ari trust --yes", "ari trust --revoke", "ari trust --json"],
  json: true,
  name: "trust",
  run: async (ctx) => {
    if (ctx.args.revoke && ctx.args.yes) throw new UsageError("--revoke and --yes conflict", "Pass only one of them");
    const root = await projectRoot();
    const config = readConfig(root);
    const environment = trustedByEnvironment();
    if (ctx.args.revoke) {
      const revoked = removeTrustRecord(root);
      const report = { ...trustStatus(root, config), action: revoked ? "revoked" : "none", environment } as const;
      ctx.output.result(report, renderTrust);
      return undefined;
    }
    const before = trustStatus(root, config);
    const granted = needsTrust(before) && (ctx.args.yes || (await askInTerminal(ctx.json, before)));
    const status = granted ? grantTrust(root, config) : before;
    const report: TrustReport = { ...status, action: granted ? "trusted" : "none", environment };
    ctx.output.result(report, renderTrust);
    return needsTrust(status) && !environment ? FAILURE_EXIT_CODE : undefined;
  },
});

async function askInTerminal(json: boolean, status: TrustStatus): Promise<boolean> {
  if (!canPrompt({ json })) return false;
  return askToTrust(status.root, status.commands);
}

function renderTrust(report: TrustReport): string {
  const lines = [`Trust for ${report.root}: ${stateText(report)}`, ...commandLines(report.commands)];
  const tail = [
    ...(report.action === "trusted" ? ["Trusted the commands above"] : []),
    ...(report.action === "revoked" ? ["Revoked the trust record of this repository"] : []),
    ...(report.environment
      ? [`${TRUST_ENVIRONMENT_VARIABLE}=1 is set, so ari runs these commands without a record`]
      : []),
    ...(needsTrust(report) && report.action !== "revoked"
      ? ["Review the commands above, then run 'ari trust --yes' or answer the prompt in a terminal"]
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

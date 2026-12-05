import { existsSync } from "node:fs";
import { type ConfigManager, color, Exit } from "@r5n/cli-core";
import { safeDetail } from "../../alerts/text";
import type { PoolConfig } from "../../config/pools";
import { exitOn, exitOnAsync } from "../../exit-on";
import { GitHubApiError, githubConnection } from "../../github";
import type { ForkPolicy } from "../../github/policy";
import {
  approvalText,
  createGuardReader,
  type GuardFinding,
  type GuardRecord,
  GuardRecordError,
  type MintedRunners,
  mintedRunners,
  type PoolSnapshot,
  readGuardRecord,
  scopeName,
  visibilityText,
} from "../../guard";
import { homeOf } from "../../home";
import { LedgerFileError, ledgerPath, readLedgerSlots } from "../../supervisor";
import type { HydraConfig } from "../../types";

export const GUARD_HINT =
  "Check the GitHub credentials: the guard reads runner groups, their repositories and runners, and the fork pull request policy, which needs gh with the admin:org scope (admin access for a repository pool), or a GitHub App that may read the organisation's self-hosted runners and Actions settings";

export const LEDGER_HINT = "Repair the ledger, or restore it from a backup";

export function guardedPools(config: ConfigManager<HydraConfig>): Record<string, PoolConfig> {
  const pools = config.get("pools") ?? {};
  if (Object.keys(pools).length === 0) throw new Exit("This home has no pools to guard", "Add one with hydra pool add");
  return pools;
}

export async function readSnapshots(
  config: ConfigManager<HydraConfig>,
  pools: Readonly<Record<string, PoolConfig>>,
): Promise<Record<string, PoolSnapshot>> {
  return exitOnAsync(GitHubApiError, GUARD_HINT, () =>
    createGuardReader(githubConnection(config).client).snapshots(pools),
  );
}

export function readRecordOrExit(home: string): GuardRecord | undefined {
  return exitOn(GuardRecordError, "Repair or remove it, then run hydra guard record", () => readGuardRecord(home));
}

export function ledgerRunners(config: ConfigManager<HydraConfig>): MintedRunners {
  const home = homeOf(config);
  if (!existsSync(ledgerPath(home))) return mintedRunners([]);
  return exitOn(LedgerFileError, LEDGER_HINT, () => mintedRunners(readLedgerSlots(home)));
}

export function snapshotLines(snapshot: Omit<PoolSnapshot, "runners">): string[] {
  return [scopeLine(snapshot), forkLine(snapshot)].map((line) => `  ${line}`);
}

export function findingLines(findings: readonly GuardFinding[], mark = color.red("✗")): string[] {
  return findings.flatMap((finding) => [
    `  ${mark} ${finding.detail}`,
    ...(finding.names ?? []).map((name) => color.dim(`      ${safeDetail(name)}`)),
  ]);
}

function scopeLine({ scope }: Omit<PoolSnapshot, "runners">): string {
  if (scope.kind === "repo") return `${scopeName(scope)}: ${scope.visibility}`;
  const group = scope.group;
  if (!group) return `${scopeName(scope)}: does not exist`;
  const repositories = group.repositories ? ` (${group.repositories.length})` : "";
  const workflows = group.restrictedToWorkflows
    ? `${group.selectedWorkflows.length} selected workflows`
    : "any workflow";
  const publicAccess = group.allowsPublicRepositories ? "public repositories allowed" : "public repositories refused";
  return `${scopeName(scope)} (id ${group.id}): ${visibilityText(group.visibility)}${repositories}, ${publicAccess}, ${workflows}`;
}

function forkLine({ forkPolicy }: Omit<PoolSnapshot, "runners">): string {
  const parts = [
    privateForkText(forkPolicy),
    forkPolicy.approval ? `approval for ${approvalText(forkPolicy.approval)}` : "",
  ];
  return `fork pull requests: ${parts.filter(Boolean).join("; ")}`;
}

function privateForkText({ privateRepositories: settings }: ForkPolicy): string {
  if (!settings) return "";
  if (!settings.runWorkflows) return "workflows of private repositories do not run";
  const extras = [
    settings.requireApproval ? "after approval" : "without approval",
    settings.sendWriteTokens ? "with write tokens" : "",
    settings.sendSecrets ? "with secrets and variables" : "",
  ].filter(Boolean);
  return `workflows of private repositories run ${extras.join(", ")}`;
}

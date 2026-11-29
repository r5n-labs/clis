import type { PoolConfig } from "../config/pools";
import type { ForkPolicy, PrivateForkSettings } from "../github/policy";
import type { SlotRecord } from "../supervisor/slot-machine";
import type { PoolBaseline } from "./record";
import { type GroupState, type GuardRunner, type PoolScope, type PoolSnapshot, scopeName } from "./snapshot";

export type GuardFindingKind = "changed" | "foreign-runner" | "public-access" | "unrecorded";

export type GuardFinding = { detail: string; kind: GuardFindingKind; names?: string[] };

export type MintedRunners = { ids: ReadonlySet<number>; names: ReadonlySet<string> };

export type GuardInput = {
  baseline: PoolBaseline | undefined;
  config: PoolConfig;
  minted: MintedRunners;
  snapshot: PoolSnapshot;
};

type Flag = { off: string; on: string };

const PUBLIC = "public";
const NO_BASELINE = "the guard record holds no baseline for this pool";

const PRIVATE_FORK_FLAGS: Record<keyof PrivateForkSettings, Flag> = {
  requireApproval: {
    off: "no longer requires approval for fork pull request workflows of private repositories",
    on: "now requires approval for fork pull request workflows of private repositories",
  },
  runWorkflows: {
    off: "no longer runs workflows from fork pull requests of private repositories",
    on: "now runs workflows from fork pull requests of private repositories",
  },
  sendSecrets: {
    off: "no longer sends secrets and variables to fork pull request workflows",
    on: "now sends secrets and variables to fork pull request workflows",
  },
  sendWriteTokens: {
    off: "no longer sends write tokens to fork pull request workflows",
    on: "now sends write tokens to fork pull request workflows",
  },
};

export function mintedRunners(slots: readonly Pick<SlotRecord, "name" | "runner">[]): MintedRunners {
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const slot of slots) {
    if (slot.runner) ids.add(slot.runner.id);
    else names.add(slot.name);
  }
  return { ids, names };
}

export function isMinted(minted: MintedRunners, runner: GuardRunner): boolean {
  return minted.ids.has(runner.id) || minted.names.has(runner.name);
}

export function guardFindings({ baseline, config, minted, snapshot }: GuardInput): GuardFinding[] {
  const findings = publicAccess(config, snapshot.scope);
  if (!baseline) return [...findings, { detail: NO_BASELINE, kind: "unrecorded" }];
  const unrecorded = recordProblem(baseline, config, snapshot.scope);
  if (unrecorded) return [...findings, { detail: unrecorded, kind: "unrecorded" }];
  findings.push(...settingChanges(baseline, snapshot));
  const accepted = new Set(baseline.acceptedRunners.map((runner) => runner.id));
  for (const runner of snapshot.runners) {
    if (isMinted(minted, runner) || accepted.has(runner.id)) continue;
    findings.push({
      detail: `runner ${runner.id} in ${scopeName(snapshot.scope)} was not minted by this fleet`,
      kind: "foreign-runner",
      names: [runner.name],
    });
  }
  return findings;
}

export function publicAccess(config: PoolConfig, scope: PoolScope): GuardFinding[] {
  if (!config.secretBearing) return [];
  const open = scope.kind === "org" ? scope.group?.allowsPublicRepositories === true : scope.visibility === PUBLIC;
  if (!open) return [];
  const where =
    scope.kind === "org" ? `${scopeName(scope)} allows public repositories` : `${scopeName(scope)} is public`;
  return [{ detail: `${where}, and the pool is secret-bearing`, kind: "public-access" }];
}

export function settingChanges(before: Omit<PoolBaseline, "acceptedRunners">, after: PoolSnapshot): GuardFinding[] {
  return [...scopeChanges(before.scope, after.scope), ...forkChanges(after.scope, before.forkPolicy, after.forkPolicy)];
}

function recordProblem(baseline: PoolBaseline, config: PoolConfig, scope: PoolScope): string | undefined {
  if (baseline.url !== config.url) return `the guard record holds the pool with ${baseline.url}`;
  const recorded = baseline.scope.kind === "org" ? baseline.scope.groupName : undefined;
  const current = scope.kind === "org" ? scope.groupName : undefined;
  if (recorded?.toLowerCase() !== current?.toLowerCase()) {
    return `the guard record holds the pool in runner group ${recorded ?? "(none)"}`;
  }
  return undefined;
}

function scopeChanges(before: PoolScope, after: PoolScope): GuardFinding[] {
  const name = scopeName(after);
  if (before.kind === "repo" && after.kind === "repo") {
    return before.visibility === after.visibility
      ? []
      : [changed(`${name} is now ${after.visibility}, recorded ${before.visibility}`)];
  }
  if (before.kind !== "org" || after.kind !== "org") return [changed(`${name} is not the recorded kind of target`)];
  if (!after.group) return [changed(`${name} no longer exists`)];
  if (!before.group) return [changed(`${name} exists again`)];
  return groupChanges(name, before.group, after.group);
}

function groupChanges(name: string, before: GroupState, after: GroupState): GuardFinding[] {
  const findings: GuardFinding[] = [];
  if (before.id !== after.id) findings.push(changed(`${name} is now id ${after.id}, recorded id ${before.id}`));
  if (before.visibility !== after.visibility) {
    findings.push(
      changed(`${name} now admits ${visibilityText(after.visibility)}, recorded ${visibilityText(before.visibility)}`),
    );
  }
  findings.push(
    ...flag(name, before.allowsPublicRepositories, after.allowsPublicRepositories, {
      off: "no longer allows public repositories",
      on: "now allows public repositories",
    }),
    ...flag(name, before.restrictedToWorkflows, after.restrictedToWorkflows, {
      off: "is no longer restricted to selected workflows",
      on: "is now restricted to selected workflows",
    }),
  );
  const workflowsAdded = missing(after.selectedWorkflows, before.selectedWorkflows);
  const workflowsRemoved = missing(before.selectedWorkflows, after.selectedWorkflows);
  if (workflowsAdded.length > 0) {
    findings.push(listed(`${name} lists ${count(workflowsAdded.length, "workflow")} more`, workflowsAdded));
  }
  if (workflowsRemoved.length > 0) {
    findings.push(listed(`${name} lists ${count(workflowsRemoved.length, "workflow")} fewer`, workflowsRemoved));
  }
  if (before.repositories && after.repositories) {
    const recorded = new Set(before.repositories.map((repository) => repository.id));
    const current = new Set(after.repositories.map((repository) => repository.id));
    const added = after.repositories.filter((repository) => !recorded.has(repository.id));
    const removed = before.repositories.filter((repository) => !current.has(repository.id));
    if (added.length > 0) findings.push(access(`may now use ${name}`, added));
    if (removed.length > 0) findings.push(access(`may no longer use ${name}`, removed));
  }
  return findings;
}

function forkChanges(scope: PoolScope, before: ForkPolicy, after: ForkPolicy): GuardFinding[] {
  const owner = scope.kind === "org" ? scope.org : scope.repository;
  const findings: GuardFinding[] = [];
  if (before.approval && after.approval && before.approval !== after.approval) {
    findings.push(
      changed(
        `${owner} now asks approval for fork pull request workflows of ${approvalText(after.approval)}, recorded ${approvalText(before.approval)}`,
      ),
    );
  }
  const recorded = before.privateRepositories;
  const current = after.privateRepositories;
  if (!recorded || !current) return findings;
  for (const key of Object.keys(PRIVATE_FORK_FLAGS) as (keyof PrivateForkSettings)[]) {
    findings.push(...flag(owner, recorded[key], current[key], PRIVATE_FORK_FLAGS[key]));
  }
  return findings;
}

function flag(subject: string, before: boolean, after: boolean, text: Flag): GuardFinding[] {
  return before === after ? [] : [changed(`${subject} ${after ? text.on : text.off}`)];
}

function changed(detail: string): GuardFinding {
  return { detail, kind: "changed" };
}

function listed(detail: string, names: string[]): GuardFinding {
  return { detail, kind: "changed", names };
}

function access(change: string, repositories: readonly { id: number; name: string }[]): GuardFinding {
  const ids = repositories.map((repository) => repository.id).join(", ");
  return listed(
    `${count(repositories.length, "repository", "repositories")} (id ${ids}) ${change}`,
    repositories.map((repository) => repository.name),
  );
}

function missing(from: readonly string[], within: readonly string[]): string[] {
  const known = new Set(within);
  return from.filter((item) => !known.has(item));
}

function count(amount: number, singular: string, plural = `${singular}s`): string {
  return `${amount} ${amount === 1 ? singular : plural}`;
}

export function visibilityText(visibility: string): string {
  if (visibility === "all") return "all repositories";
  if (visibility === "private") return "private repositories";
  if (visibility === "selected") return "selected repositories";
  return "repositories by an unknown visibility";
}

export function approvalText(policy: NonNullable<ForkPolicy["approval"]>): string {
  switch (policy) {
    case "all_external_contributors":
      return "all outside contributors";
    case "first_time_contributors":
      return "first-time contributors";
    case "first_time_contributors_new_to_github":
      return "first-time contributors new to GitHub";
  }
}

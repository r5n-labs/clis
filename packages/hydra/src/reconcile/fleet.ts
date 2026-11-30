import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import {
  deleteRunner,
  GitHubApiError,
  type GitHubConnection,
  type GitHubRunner,
  getRunner,
  githubConnection,
  isOffline,
  listRunners,
  type RunnerDeletion,
  runnerPermissionHint,
} from "../github";
import { findOtherHomes, homeOf, recordedRunnerNames } from "../home";
import { createProvider, RUNNER_FILE, type RunnerInfo, UNKNOWN_RUNNER_NAME } from "../providers";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import type { HydraConfig, RunnerEntry } from "../types";
import { compareRunners, type LocalRunner, type RunnerRow } from "./compare";

export type LocalScope = { key: string; local: LocalRunner[]; prefixes: string[]; target: GitHubTarget };

export type ScopeComparison = LocalScope & { rows: RunnerRow[] };

export type FleetComparison = { scopes: ScopeComparison[]; unreadableHomes: string[] };

export type StaleOutcome = RunnerDeletion | "changed" | "renamed";

type OtherHomeRecords = { names: Set<string>; unreadable: string[] };

const PERMISSION_STATUSES: ReadonlySet<number> = new Set([401, 403, 404]);
const LIST_HINT = "Nothing was changed; retry once GitHub answers";
const DELETE_HINT = "Registrations reported as deleted stay deleted; run hydra legacy reconcile again to finish";

export function connectFleet(config: ConfigManager<HydraConfig>): GitHubConnection {
  return githubConnection(config);
}

export async function compareFleet(
  config: ConfigManager<HydraConfig>,
  github: GitHubConnection,
): Promise<FleetComparison> {
  const scopes = await localScopes(config);
  const others = otherHomeRecords(config);
  const compared: ScopeComparison[] = [];

  for (const scope of scopes) {
    const remote = await guarded(github, scope.target, LIST_HINT, () => listRunners(github.client, scope.target));
    const rows = compareRunners({
      elsewhere: others.names,
      elsewhereUnreadable: others.unreadable.length > 0,
      github: remote,
      local: scope.local,
      prefixes: scope.prefixes,
    });
    compared.push({ ...scope, rows });
  }

  return { scopes: compared, unreadableHomes: others.unreadable };
}

export async function deleteStaleRunner(
  github: GitHubConnection,
  target: GitHubTarget,
  runner: GitHubRunner,
  fallbackHint = DELETE_HINT,
): Promise<StaleOutcome> {
  return guarded(github, target, fallbackHint, async () => {
    const current = await getRunner(github.client, target, runner.id);
    if (!current) return "gone";
    if (current.name !== runner.name) return "renamed";
    if (!isOffline(current) || current.busy) return "changed";
    return deleteRunner(github.client, target, runner.id);
  });
}

export function hasRunnerFile(runner: LocalRunner): boolean {
  return existsSync(join(runner.directory, RUNNER_FILE));
}

async function localScopes(config: ConfigManager<HydraConfig>): Promise<LocalScope[]> {
  const entries = config.get("runners") ?? [];
  const scopes = new Map<string, LocalScope>();

  for (const [profileName, profile] of Object.entries(config.get("profiles"))) {
    if (profile.provider !== "github") continue;
    const target = profileTarget(profileName, profile.url);
    const key = scopeKey(target);
    const scope = scopes.get(key) ?? { key, local: [], prefixes: [], target };
    scopes.set(key, scope);
    scope.prefixes.push(profile.name);

    const found = await createProvider(profile, config).list();
    const recorded = entries.filter((entry) => entry.profile === profileName);
    scope.local.push(...localRunners(recorded, found));
  }

  return [...scopes.values()];
}

function localRunners(recorded: RunnerEntry[], found: RunnerInfo[]): LocalRunner[] {
  const byId = new Map(found.map((info) => [info.id, info]));
  const runners = recorded.map((entry) => {
    const info = byId.get(entry.id);
    byId.delete(entry.id);
    return localRunner(entry.id, entry.directory, info, entry);
  });
  return [...runners, ...[...byId.values()].map((info) => localRunner(info.id, info.directory, info, undefined))];
}

function localRunner(
  id: string,
  directory: string,
  info: RunnerInfo | undefined,
  entry: RunnerEntry | undefined,
): LocalRunner {
  const registered = info ? registeredName(info) : undefined;
  const status = info?.status ?? "unknown";
  const names = [...new Set([registered, entry?.name, id].filter((name): name is string => Boolean(name)))];
  return {
    agentId: info?.agentId ?? entry?.agentId,
    directory,
    id,
    name: registered ?? entry?.name ?? id,
    names,
    orphaned: entry !== undefined && status === "unknown",
    status,
  };
}

function registeredName(info: RunnerInfo): string | undefined {
  return info.name === UNKNOWN_RUNNER_NAME ? undefined : info.name;
}

function otherHomeRecords(config: ConfigManager<HydraConfig>): OtherHomeRecords {
  const names = new Set<string>();
  const unreadable: string[] = [];

  for (const other of findOtherHomes(homeOf(config), process.cwd(), process.env)) {
    const recorded = recordedRunnerNames(other.path);
    if (!recorded) unreadable.push(other.path);
    for (const name of recorded ?? []) names.add(name);
  }

  return { names, unreadable };
}

export function profileTarget(profileName: string, url: string): GitHubTarget {
  try {
    return parseGitHubUrl(url);
  } catch (error) {
    throw new Exit(
      `profiles.${profileName}.url: ${(error as Error).message}`,
      "Use a github.com repository or organisation URL",
    );
  }
}

export function scopeKey(target: GitHubTarget): string {
  return (target.kind === "repo" ? `repo:${target.owner}/${target.repo}` : `org:${target.org}`).toLowerCase();
}

export async function guarded<T>(
  github: GitHubConnection,
  target: GitHubTarget,
  fallbackHint: string,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof GitHubApiError)) throw error;
    const permission = error.status !== undefined && PERMISSION_STATUSES.has(error.status);
    throw new Exit(error.message, permission ? runnerPermissionHint(github.credentials.kind, target) : fallbackHint);
  }
}

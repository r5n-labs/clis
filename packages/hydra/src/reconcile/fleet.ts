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
import { createProvider, type RunnerInfo, UNKNOWN_RUNNER_NAME } from "../providers";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import type { HydraConfig, RunnerEntry } from "../types";
import { compareRunners, type LocalRunner, type RunnerRow } from "./compare";

export type LocalScope = { key: string; local: LocalRunner[]; prefixes: string[]; target: GitHubTarget };

export type ScopeComparison = LocalScope & { rows: RunnerRow[] };

export type FleetComparison = { scopes: ScopeComparison[]; unreadableHomes: string[] };

export type StaleOutcome = RunnerDeletion | "changed";

type OtherHomeRecords = { names: Set<string>; unreadable: string[] };

const PERMISSION_STATUSES: ReadonlySet<number> = new Set([401, 403, 404]);
const LIST_HINT = "Nothing was changed; retry once GitHub answers";
const DELETE_HINT = "Registrations reported as deleted stay deleted; run hydra reconcile again to finish";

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
): Promise<StaleOutcome> {
  return guarded(github, target, DELETE_HINT, async () => {
    const current = await getRunner(github.client, target, runner.id);
    if (!current) return "gone";
    if (current.name !== runner.name || !isOffline(current) || current.busy) return "changed";
    return deleteRunner(github.client, target, runner.id);
  });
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
    return localRunner(entry.id, entry.name, info);
  });
  const unrecorded = [...byId.values()].filter((info) => registeredName(info) !== undefined);
  return [...runners, ...unrecorded.map((info) => localRunner(info.id, undefined, info))];
}

function localRunner(id: string, recordedName: string | undefined, info: RunnerInfo | undefined): LocalRunner {
  const registered = info ? registeredName(info) : undefined;
  const names = [...new Set([registered, recordedName, id].filter((name): name is string => Boolean(name)))];
  return {
    agentId: info?.agentId,
    id,
    name: registered ?? recordedName ?? id,
    names,
    status: info?.status ?? "unknown",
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

function profileTarget(profileName: string, url: string): GitHubTarget {
  try {
    return parseGitHubUrl(url);
  } catch (error) {
    throw new Exit(
      `profiles.${profileName}.url: ${(error as Error).message}`,
      "Use a github.com repository or organisation URL",
    );
  }
}

function scopeKey(target: GitHubTarget): string {
  return (target.kind === "repo" ? `repo:${target.owner}/${target.repo}` : `org:${target.org}`).toLowerCase();
}

async function guarded<T>(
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

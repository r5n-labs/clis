import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { attempt, type ConfigManager, Exit, errorMessage } from "@r5n/cli-core";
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
import {
  createProvider,
  RUNNER_FILE,
  type RunnerInfo,
  readRunnerRegistration,
  UNKNOWN_RUNNER_NAME,
} from "../providers";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { compareRunners, type LocalRunner, type RunnerRow } from "./compare";

export type LocalScope = { key: string; local: LocalRunner[]; prefixes: string[]; target: GitHubTarget };

export type ScopeComparison = LocalScope & { rows: RunnerRow[] };

export type FleetComparison = { scopes: ScopeComparison[]; unreadableHomes: string[] };

export type StaleOutcome = RunnerDeletion | "changed" | "renamed";

type OtherHomeRecords = { names: Set<string>; unreadable: string[] };

type HomeScopes = { homeNames: ReadonlySet<string>; scopes: LocalScope[] };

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
  const { homeNames, scopes } = await localScopes(config);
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
      protectedNames: homeNames,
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

async function localScopes(config: ConfigManager<HydraConfig>): Promise<HomeScopes> {
  const profiles = Object.entries(config.get("profiles")).filter(([, profile]) => profile.provider === "github");
  const scopes = new Map<string, LocalScope>();
  const profileScopes = new Map<string, LocalScope>();
  const directoryScopes = new Map<string, Set<LocalScope>>();
  const listers = new Map<string, Profile>();

  for (const [profileName, profile] of profiles) {
    const target = profileTarget(profileName, profile.url);
    const key = scopeKey(target);
    const scope = scopes.get(key) ?? { key, local: [], prefixes: [], target };
    scopes.set(key, scope);
    scope.prefixes.push(profile.name);
    profileScopes.set(profileName, scope);
    const directory = resolve(profile.directory);
    directoryScopes.set(directory, (directoryScopes.get(directory) ?? new Set()).add(scope));
    if (!listers.has(directory)) listers.set(directory, profile);
  }

  const found = new Map<string, RunnerInfo>();
  for (const profile of listers.values()) {
    for (const info of await createProvider(profile, config).list()) found.set(resolve(info.directory), info);
  }

  const recorded = new Set<string>();
  for (const entry of config.get("runners") ?? []) {
    const scope = Object.hasOwn(config.get("profiles"), entry.profile) ? profileScopes.get(entry.profile) : undefined;
    const directory = resolve(entry.directory);
    if (!scope || recorded.has(directory)) continue;
    recorded.add(directory);
    scope.local.push(localRunner(entry.id, entry.directory, found.get(directory), entry));
  }

  const homeNames = new Set<string>();
  for (const [directory, info] of found) {
    if (recorded.has(directory)) continue;
    const runner = localRunner(info.id, info.directory, info, undefined);
    for (const name of runner.names) homeNames.add(name);
    const owner = scopes.get((await registrationKey(info.directory)) ?? "");
    const targets = owner ? [owner] : [...(directoryScopes.get(resolve(dirname(info.directory))) ?? [])];
    for (const scope of targets) scope.local.push(runner);
  }

  return { homeNames, scopes: [...scopes.values()] };
}

async function registrationKey(directory: string): Promise<string | undefined> {
  const { gitHubUrl } = await readRunnerRegistration(directory);
  return gitHubUrl ? urlScopeKey(gitHubUrl) : undefined;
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
      `profiles.${profileName}.url: ${errorMessage(error)}`,
      "Use a github.com repository or organisation URL",
    );
  }
}

export function scopeKey(target: GitHubTarget): string {
  return (target.kind === "repo" ? `repo:${target.owner}/${target.repo}` : `org:${target.org}`).toLowerCase();
}

export function urlScopeKey(url: string): string | undefined {
  return attempt(() => scopeKey(parseGitHubUrl(url)));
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

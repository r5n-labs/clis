import { lstat, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { type GitHubConnection, type GitHubRunner, listRunners } from "../github";
import { HOME_ENV, HOME_FLAG } from "../home";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import {
  type HostProcess,
  type ProcessState,
  processSnapshot,
  readPid,
  runnerProcessState,
} from "../providers/processes";
import { connectFleet, guarded, profileTarget, scopeKey } from "../reconcile/fleet";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { type Registration, type RunnerLayout, readRegistration, runnerLayout } from "./layout";

export type LegacyScope = { key: string; registered: Map<number, GitHubRunner>; target: GitHubTarget };

export type LegacyRunner = {
  directory: string;
  entry?: RunnerEntry;
  github?: GitHubRunner;
  layout: RunnerLayout;
  name: string;
  pid?: number;
  process: ProcessState;
  profile?: string;
  refusal?: string;
  registration?: Registration;
  scope?: LegacyScope;
};

export type OwnRunner = LegacyRunner & { entry: RunnerEntry; refusal: undefined; scope: LegacyScope };

export type LeftoverRecord = LegacyRunner & { entry: RunnerEntry; scope: LegacyScope };

export type DirectoryKind = "directory" | "missing" | "other";

export type LegacyInventory = { runners: LegacyRunner[]; scopes: LegacyScope[] };

const LIST_HINT = "Nothing was changed; retry once GitHub answers";
const UNRECORDED = "config.json does not record it";
const MISSING_DIRECTORY = "its directory is missing";

export async function takeInventory(
  config: ConfigManager<HydraConfig>,
  github: GitHubConnection,
): Promise<LegacyInventory> {
  const profiles = config.get("profiles");
  const scopes = new Map<string, LegacyScope>();
  for (const [name, profile] of Object.entries(profiles)) {
    if (profile.provider !== "github") continue;
    const target = profileTarget(name, profile.url);
    scopes.set(scopeKey(target), { key: scopeKey(target), registered: new Map(), target });
  }
  for (const scope of scopes.values()) {
    const listed = await guarded(github, scope.target, LIST_HINT, () => listRunners(github.client, scope.target));
    for (const runner of listed) scope.registered.set(runner.id, runner);
  }

  const processes = await processSnapshot();
  const runners: LegacyRunner[] = [];
  const recorded = new Set<string>();
  for (const entry of config.get("runners") ?? []) {
    recorded.add(resolve(entry.directory));
    const profile = Object.hasOwn(profiles, entry.profile) ? profiles[entry.profile] : undefined;
    runners.push(await recordedRunner(entry, profile, scopes, processes));
  }

  const directories = new Set(
    Object.values(profiles)
      .filter((profile) => profile.provider === "github")
      .map((profile) => resolve(profile.directory)),
  );
  for (const directory of directories) {
    for (const child of await subdirectories(directory)) {
      if (recorded.has(child)) continue;
      recorded.add(child);
      runners.push(await unrecordedRunner(child, scopes, processes));
    }
  }

  return { runners, scopes: [...scopes.values()] };
}

export function isOwn(runner: LegacyRunner): runner is OwnRunner {
  return runner.refusal === undefined && runner.entry !== undefined && runner.scope !== undefined;
}

export function isLeftoverRecord(runner: LegacyRunner): runner is LeftoverRecord {
  return (
    runner.refusal === MISSING_DIRECTORY &&
    runner.entry !== undefined &&
    runner.scope !== undefined &&
    runner.process.kind === "stopped"
  );
}

export function listedRegistration(runner: LeftoverRecord): GitHubRunner | undefined {
  const { agentId, id, name } = runner.entry;
  return [...runner.scope.registered.values()].find((registered) =>
    agentId === undefined
      ? [id, name].some((recorded) => typeof recorded === "string" && sameName(recorded, registered.name))
      : registered.id === agentId,
  );
}

export async function refreshProcess(runner: LegacyRunner): Promise<ProcessState> {
  return runnerProcessState(runner.directory, await readPid(runner.directory), await processSnapshot());
}

async function recordedRunner(
  entry: RunnerEntry,
  profile: Profile | undefined,
  scopes: Map<string, LegacyScope>,
  processes: readonly HostProcess[],
): Promise<LegacyRunner> {
  const local = await localState(resolve(entry.directory), processes);
  const scope = profile?.provider === "github" ? scopes.get(scopeKey(parseGitHubUrl(profile.url))) : undefined;
  const github =
    local.registration?.agentId === undefined ? undefined : scope?.registered.get(local.registration.agentId);
  const runner: LegacyRunner = { ...local, entry, github, name: entry.id, profile: entry.profile, scope };
  return { ...runner, refusal: await ownershipProblem(runner, profile) };
}

async function unrecordedRunner(
  directory: string,
  scopes: Map<string, LegacyScope>,
  processes: readonly HostProcess[],
): Promise<LegacyRunner> {
  const local = await localState(directory, processes);
  const scope = registrationScope(local.registration, scopes);
  const agentId = local.registration?.agentId;
  const github = agentId === undefined ? undefined : scope?.registered.get(agentId);
  const name = local.registration?.agentName ?? basename(directory);
  return { ...local, github, name, refusal: UNRECORDED, scope };
}

async function localState(directory: string, processes: readonly HostProcess[]) {
  const pid = await readPid(directory);
  return {
    directory,
    layout: await runnerLayout(directory),
    pid,
    process: runnerProcessState(directory, pid, processes),
    registration: await readRegistration(directory),
  };
}

async function ownershipProblem(runner: LegacyRunner, profile: Profile | undefined): Promise<string | undefined> {
  const { directory, entry, github, registration, scope } = runner;
  if (!entry) return UNRECORDED;
  if (!profile) return `its profile ${entry.profile} is not in config.json`;
  if (profile.provider !== "github" || !scope) return "its profile does not use GitHub";
  if (dirname(directory) !== resolve(profile.directory)) return "its directory is not in its profile's directory";
  const kind = await directoryKind(directory);
  if (kind === "missing") return MISSING_DIRECTORY;
  if (kind !== "directory") return "its directory is a symbolic link or not a directory";
  if (!registration) return "it has no readable .runner file";
  if (registration.agentId === undefined || registration.agentName === undefined) {
    return "its .runner file records no runner id or name";
  }
  const names = [entry.id, entry.name].filter((name): name is string => typeof name === "string");
  if (!names.some((name) => sameName(name, registration.agentName as string))) {
    return `it is registered as ${registration.agentName}, not as ${entry.id}`;
  }
  if (registrationKey(registration) !== scope.key) {
    return "its .runner file names another organisation or repository";
  }
  if (github && !sameName(github.name, registration.agentName)) {
    return `GitHub lists runner ${github.id} as ${github.name}`;
  }
  return undefined;
}

function registrationScope(
  registration: Registration | undefined,
  scopes: Map<string, LegacyScope>,
): LegacyScope | undefined {
  const key = registrationKey(registration);
  return key === undefined ? undefined : scopes.get(key);
}

function registrationKey(registration: Registration | undefined): string | undefined {
  if (!registration?.gitHubUrl) return undefined;
  try {
    return scopeKey(parseGitHubUrl(registration.gitHubUrl));
  } catch {
    return undefined;
  }
}

async function subdirectories(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => join(directory, entry.name));
  } catch {
    return [];
  }
}

export async function directoryKind(directory: string): Promise<DirectoryKind> {
  try {
    return (await lstat(directory)).isDirectory() ? "directory" : "other";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "other";
  }
}

function sameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export async function openFleet(
  config: ConfigManager<HydraConfig>,
): Promise<{ github: GitHubConnection; inventory: LegacyInventory }> {
  if (Object.keys(config.get("profiles")).length === 0) {
    throw new Exit("No profiles configured", `Select the 0.x fleet's home with ${HOME_FLAG} <path> or ${HOME_ENV}`);
  }
  const github = connectFleet(config);
  return { github, inventory: await takeInventory(config, github) };
}

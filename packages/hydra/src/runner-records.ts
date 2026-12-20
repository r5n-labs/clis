import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { acquireLockFileAsync, type ConfigManager, Exit, type LockHolder, releaseLockFile } from "@r5n/cli-core";
import { loadConfig } from "./config/load";
import { homeOf } from "./home";
import type { DesiredState, HydraConfig, Profile, RunnerEntry } from "./types";

const LOCK_FILE = "runner-records.lock";
const LOCK_TIMEOUT_MS = 10_000;
const LOCK_POLL_MS = 50;
const STALE_LOCK_MS = 60_000;
const STALE_GUARD_MS = 5000;

export const DIRECTORY_MOVED = "RunnerDirectoryMoved";

export async function updateRunnerRecords(
  config: ConfigManager<HydraConfig>,
  change: (current: RunnerEntry[]) => RunnerEntry[],
): Promise<RunnerEntry[]> {
  const lock = join(homeOf(config), LOCK_FILE);
  const owner = await acquire(lock);
  try {
    const fresh = loadConfig(homeOf(config));
    if (fresh.failure) throw fresh.failure;
    const next = change(fresh.get("runners") ?? []);
    config.set("runners", next);
    return next;
  } finally {
    releaseLockFile(lock, owner);
  }
}

export async function recordRunner(config: ConfigManager<HydraConfig>, entry: RunnerEntry): Promise<void> {
  await updateRunnerRecords(config, (current) => [...current.filter((other) => !sameRecord(other, entry)), entry]);
}

export async function setDesiredState(
  config: ConfigManager<HydraConfig>,
  profile: string,
  ids: readonly string[],
  desired: DesiredState,
): Promise<void> {
  if (ids.length === 0) return;
  await updateRunnerRecords(config, (current) =>
    current.map((entry) => (entry.profile === profile && ids.includes(entry.id) ? { ...entry, desired } : entry)),
  );
}

export async function dropRunnerRecords(
  config: ConfigManager<HydraConfig>,
  profile: string,
  ids: readonly string[],
): Promise<void> {
  await updateRunnerRecords(config, (current) =>
    current.filter((entry) => entry.profile !== profile || !ids.includes(entry.id)),
  );
}

export function assertRecordedDirectory(profile: Profile, entry: RunnerEntry): void {
  const expected = resolve(profile.directory, entry.id);
  if (resolve(entry.directory) === expected) return;
  throw new Exit(
    `Runner ${entry.id} is recorded in ${entry.directory}, but profile "${entry.profile}" keeps its runners in ${profile.directory}`,
    `Restore the profile's directory in config.json, or move the runner directory to ${expected}`,
    undefined,
    { tag: DIRECTORY_MOVED },
  );
}

function sameRecord(left: RunnerEntry, right: RunnerEntry): boolean {
  return left.profile === right.profile && left.id === right.id;
}

async function acquire(lock: string): Promise<string> {
  const owner = randomUUID();
  const policy = {
    isGuardStale: abandonedGuard,
    isStale: abandoned,
    owner,
    pollMs: LOCK_POLL_MS,
    timeoutMs: LOCK_TIMEOUT_MS,
  };
  if (await acquireLockFileAsync(lock, policy)) return owner;
  throw new Exit(
    `Another Hydra command holds the config lock ${lock}`,
    "Retry once it finishes; delete the lock only when no Hydra command is running",
    undefined,
    { tag: "ConfigLocked" },
  );
}

function abandoned(holder: LockHolder): boolean {
  return Date.now() - holder.modifiedMs > STALE_LOCK_MS;
}

function abandonedGuard(holder: LockHolder): boolean {
  return Date.now() - holder.modifiedMs > STALE_GUARD_MS;
}

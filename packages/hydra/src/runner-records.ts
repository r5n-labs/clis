import { mkdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ConfigManager, Exit, hasErrorCode } from "@r5n/cli-core";
import { loadConfig } from "./config/load";
import { homeOf } from "./home";
import type { DesiredState, HydraConfig, Profile, RunnerEntry } from "./types";

const LOCK_DIR = ".config.lock";
const LOCK_TIMEOUT_MS = 10_000;
const LOCK_POLL_MS = 50;
const STALE_LOCK_MS = 60_000;

export const DIRECTORY_MOVED = "RunnerDirectoryMoved";

export async function updateRunnerRecords(
  config: ConfigManager<HydraConfig>,
  change: (current: RunnerEntry[]) => RunnerEntry[],
): Promise<RunnerEntry[]> {
  const lock = join(homeOf(config), LOCK_DIR);
  await acquire(lock);
  try {
    const fresh = loadConfig(homeOf(config));
    if (fresh.failure) throw fresh.failure;
    const next = change(fresh.get("runners") ?? []);
    config.set("runners", next);
    return next;
  } finally {
    rmSync(lock, { force: true, recursive: true });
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

async function acquire(lock: string): Promise<void> {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (true) {
    try {
      mkdirSync(lock);
      return;
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) throw error;
    }
    if (lockAge(lock) > STALE_LOCK_MS) {
      rmSync(lock, { force: true, recursive: true });
      continue;
    }
    if (Date.now() >= deadline) {
      throw new Exit(
        `Another Hydra command holds the config lock ${lock}`,
        "Retry once it finishes; delete the lock only when no Hydra command is running",
        undefined,
        { tag: "ConfigLocked" },
      );
    }
    await Bun.sleep(LOCK_POLL_MS);
  }
}

function lockAge(lock: string): number {
  try {
    return Date.now() - statSync(lock).mtimeMs;
  } catch {
    return 0;
  }
}

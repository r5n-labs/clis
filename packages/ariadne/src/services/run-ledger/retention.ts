import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareTimestampIds, isTimestampId } from "../ledger-files";
import { readableLeases } from "../run-queue/lease";
import { readRunLock } from "../run-queue/lock";
import { type RunPaths, runLogDirectory } from "../run-queue/paths";
import { TURNS_EXTENSION, turnsFile, withTurnsLock } from "./turns";

export const KEPT_RUNS = 20;

export function pruneRunFiles(paths: RunPaths, current: string): void {
  if (!existsSync(paths.turns) && !existsSync(paths.logs)) return;
  withTurnsLock(paths, () => {
    const runs = [...new Set([...turnRuns(paths), ...logRuns(paths), current])].sort(compareTimestampIds);
    const kept = new Set([current, ...protectedRuns(paths)]);
    for (const run of runs.slice(0, Math.max(0, runs.length - KEPT_RUNS))) {
      if (kept.has(run)) continue;
      rmSync(turnsFile(paths, run), { force: true });
      rmSync(runLogDirectory(paths, run), { force: true, recursive: true });
    }
  });
}

function turnRuns(paths: RunPaths): string[] {
  if (!existsSync(paths.turns)) return [];
  return readdirSync(paths.turns)
    .filter((name) => name.endsWith(TURNS_EXTENSION))
    .map((name) => basename(name, TURNS_EXTENSION))
    .filter(isTimestampId);
}

function logRuns(paths: RunPaths): string[] {
  if (!existsSync(paths.logs)) return [];
  return readdirSync(paths.logs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isTimestampId(entry.name))
    .map((entry) => entry.name);
}

function protectedRuns(paths: RunPaths): string[] {
  const leases = readableLeases(paths).map((lease) => lease.run);
  try {
    const lock = readRunLock(paths);
    return lock === null ? leases : [...leases, lock.run];
  } catch (error) {
    if (error instanceof Exit) return leases;
    throw error;
  }
}

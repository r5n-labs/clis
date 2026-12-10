import { existsSync } from "node:fs";
import { join } from "node:path";
import { attempt, type ConfigManager } from "@r5n/cli-core";
import { fileAlertStore } from "../alerts/store";
import { configuredSinks } from "../config/alerts";
import { DEFAULT_PROFILE } from "../constants";
import { defaultHome, homeOf, workingDirectoryHome } from "../home";
import { pidAnswers, readPidSync } from "../providers/processes";
import { RUNNER_FILE } from "../providers/runner-file";
import { daemonPath, serviceKind, serviceLabel, servicePlacement } from "../service/definition";
import { supervisorDirectory } from "../supervisor/lock";
import type { HydraConfig, RunnerEntry } from "../types";
import type { HomeSnapshot, RunnerSnapshot } from "./rules";

export function serviceFiles(home: string, env: Record<string, string | undefined>): string[] {
  const kind = serviceKind();
  if (!kind) return [];
  const label = serviceLabel(home, defaultHome(env));
  return [servicePlacement(kind, label).path, ...(kind === "launchd" ? [daemonPath(label)] : [])];
}

export function readHomeSnapshot(config: ConfigManager<HydraConfig>, cwd: string): HomeSnapshot {
  const home = homeOf(config);
  const broken = config.exists() && config.failure !== undefined;
  const otherHome = attempt(() => workingDirectoryHome(home, cwd));
  const base = { broken, home, serviceSupported: serviceKind() !== undefined, ...(otherHome ? { otherHome } : {}) };
  if (broken) return base;

  const sinks = attempt(() => configuredSinks(config.get("alerts")));
  const supervisor = supervisorDirectory(home);
  return {
    ...base,
    configured: config.exists(),
    defaultProfile: attempt(() => config.get("defaultProfile")) ?? DEFAULT_PROFILE,
    profiles: attempt(() =>
      Object.entries(config.get("profiles")).map(([name, profile]) => ({
        name,
        numberOfMachines: profile.numberOfMachines,
      })),
    ),
    runners: attempt(() => (config.get("runners") ?? []).map(runnerSnapshot)),
    serviceDefined: attempt(() => serviceFiles(home, process.env).some((path) => existsSync(path))),
    sinks,
    stoppedSinks: attempt(() => {
      const { stopped } = fileAlertStore(home).load();
      return (sinks ?? []).filter((sink) => stopped[sink] !== undefined);
    }),
    supervisorAlive: attempt(() => alive(supervisor)),
    supervisorSeen: attempt(() => existsSync(supervisor)),
  };
}

function runnerSnapshot(entry: RunnerEntry): RunnerSnapshot {
  return {
    alive: attempt(() => alive(entry.directory)),
    desired: entry.desired,
    id: entry.id,
    profile: entry.profile,
    registered: attempt(() => existsSync(join(entry.directory, RUNNER_FILE))),
  };
}

function alive(directory: string): boolean {
  const pid = readPidSync(directory);
  return pid !== undefined && pidAnswers(pid);
}

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Exit, errorCode, errorMessage } from "@r5n/cli-core";
import {
  awaitRunnerExit,
  type HostProcess,
  ownedRunnerGroups,
  PID_FILE,
  pidFileState,
  processSnapshot,
  RUN_SCRIPT,
  readPid,
  runnerLauncher,
  runsJob,
} from "./processes";
import { RUNNER_FILE } from "./runner-file";
import { withRunnerLock } from "./runner-lock";

export type StartResult = "running" | "started" | "unwanted";

export type StartOptions = { wanted?: (id: string) => boolean };

export type StopResult = "not-running" | "stale-pid" | "stopped";

export type ProvisioningProblem = "incomplete" | "missing-directory" | "unregistered";

const RUNNER_ENV_KEYS: ReadonlySet<string> = new Set([
  "HOME",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "LANG",
  "LOGNAME",
  "NO_PROXY",
  "PATH",
  "SHELL",
  "TERM",
  "TMPDIR",
  "TZ",
  "USER",
  "http_proxy",
  "https_proxy",
  "no_proxy",
]);
const RUNNER_ENV_PREFIXES: readonly string[] = ["LC_"];

const PROBLEM_TEXT: Record<ProvisioningProblem, string> = {
  incomplete: "its runner files are incomplete (no run.sh)",
  "missing-directory": "its directory is missing",
  unregistered: "it has no .runner file, so it is not registered",
};

export function runnerEnvironment(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        (RUNNER_ENV_KEYS.has(entry[0]) || RUNNER_ENV_PREFIXES.some((prefix) => entry[0].startsWith(prefix))),
    ),
  );
}

export function provisioningProblem(directory: string): ProvisioningProblem | undefined {
  if (!existsSync(directory)) return "missing-directory";
  if (!existsSync(join(directory, RUNNER_FILE))) return "unregistered";
  if (!existsSync(join(directory, RUN_SCRIPT))) return "incomplete";
  return undefined;
}

export function notProvisioned(id: string, directory: string, problem: ProvisioningProblem, operation: string): Exit {
  const hint =
    problem === "incomplete"
      ? "Run hydra update to restore its runner files"
      : `Drop its record with hydra remove <profile> ${id}, then run hydra start <profile> --create; hydra cleanup --registrations deletes a leftover GitHub registration`;
  return new Exit(`Cannot ${operation} runner ${id}: ${PROBLEM_TEXT[problem]} (${directory})`, hint, undefined, {
    tag: "RunnerNotProvisioned",
  });
}

export async function startRunnerProcess(
  id: string,
  directory: string,
  wanted: () => boolean = () => true,
): Promise<StartResult> {
  const problem = provisioningProblem(directory);
  if (problem) throw notProvisioned(id, directory, problem, "start");

  return withRunnerLock(id, directory, async () => {
    if (!wanted()) return "unwanted";
    const processes = await processSnapshot();
    const state = await pidFileState(directory, processes);
    if (state.kind === "alive") return "running";
    const groups = ownedRunnerGroups(directory, processes);
    if (groups.length > 0) {
      await adoptRunner(id, directory, groups, processes);
      return "running";
    }
    if (state.kind !== "absent") await removePidFile(directory, state.pid);

    const pid = await spawnRunner(id, directory);
    await writeFile(join(directory, PID_FILE), String(pid));
    return "started";
  });
}

export async function stopRunnerProcess(id: string, directory: string): Promise<StopResult> {
  if (!existsSync(directory)) return "not-running";
  const signalled = await withRunnerLock(id, directory, () => signalRunnerGroups(id, directory));
  if (signalled.kind === "idle") return signalled.outcome;

  if ((await awaitRunnerExit(directory, signalled.tracked)) === "stopped") {
    await withRunnerLock(id, directory, () => removePidFile(directory, signalled.recorded));
    return "stopped";
  }
  throw new Exit(
    `Runner ${id} is still shutting down`,
    `Hydra sent SIGTERM to process group ${signalled.groups.join(", ")}, which cancels a running job; check it with hydra status and retry`,
    undefined,
    { tag: "RunnerStillStopping" },
  );
}

export async function runningPid(directory: string, processes: readonly HostProcess[]): Promise<number | undefined> {
  const state = await pidFileState(directory, processes);
  return state.kind === "alive" ? state.pid : undefined;
}

export function runnerBusy(directory: string, processes: readonly HostProcess[]): boolean {
  return runsJob(directory, processes);
}

async function spawnRunner(id: string, directory: string): Promise<number> {
  try {
    const child = spawn("bash", [runnerLauncher(directory)], {
      cwd: resolve(directory),
      detached: true,
      env: runnerEnvironment(process.env),
      stdio: "ignore",
    });
    await once(child, "spawn");
    if (child.pid === undefined) throw new Error("the process has no pid");
    child.unref();
    return child.pid;
  } catch (cause) {
    throw new Exit(`Cannot start runner ${id} in ${directory}`, "Check that bash is installed", undefined, {
      cause,
      tag: "RunnerStartFailed",
    });
  }
}

function signalRunner(id: string, pid: number, targets: readonly number[]): void {
  for (const target of targets) {
    try {
      process.kill(target, "SIGTERM");
      return;
    } catch (error) {
      const code = errorCode(error);
      if (code === "ESRCH") continue;
      throw new Exit(
        `Cannot signal runner ${id} (pid ${pid}): ${code ?? errorMessage(error)}`,
        "Nothing was stopped; check who owns that process",
        undefined,
        { cause: error, tag: "RunnerSignalRefused" },
      );
    }
  }
}

type Signalled =
  | { kind: "idle"; outcome: StopResult }
  | { groups: number[]; kind: "signalled"; recorded?: number; tracked?: number };

async function signalRunnerGroups(id: string, directory: string): Promise<Signalled> {
  const processes = await processSnapshot();
  const state = await pidFileState(directory, processes);
  const tracked = state.kind === "alive" ? state.pid : undefined;
  const recorded = state.kind === "absent" ? undefined : state.pid;
  const groups = [
    ...new Set([...(tracked === undefined ? [] : [tracked]), ...ownedRunnerGroups(directory, processes)]),
  ];
  if (groups.length === 0) {
    await removePidFile(directory, recorded);
    return { kind: "idle", outcome: state.kind === "recycled" ? "stale-pid" : "not-running" };
  }
  for (const group of groups) signalRunner(id, group, group === tracked ? [-group, group] : [-group]);
  return { groups, kind: "signalled", recorded, tracked };
}

async function adoptRunner(
  id: string,
  directory: string,
  groups: readonly number[],
  processes: readonly HostProcess[],
): Promise<void> {
  const [group] = groups;
  if (groups.length === 1 && group !== undefined && processes.some((process) => process.pid === group)) {
    await writeFile(join(directory, PID_FILE), String(group));
    return;
  }
  throw new Exit(
    `Runner ${id} has Runner processes that Hydra does not track (process group ${groups.join(", ")})`,
    `Stop them with hydra stop <profile> ${id}, then start the runner again`,
    undefined,
    { tag: "RunnerUntracked" },
  );
}

async function removePidFile(directory: string, expected: number | undefined): Promise<void> {
  if (expected === undefined || (await readPid(directory)) !== expected) return;
  await unlink(join(directory, PID_FILE)).catch(() => undefined);
}

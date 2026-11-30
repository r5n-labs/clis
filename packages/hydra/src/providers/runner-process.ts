import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { awaitRunnerExit, type HostProcess, PID_FILE, pidFileState, processSnapshot, runsJob } from "./processes";
import { RUNNER_FILE } from "./runner-file";

export type StartResult = "running" | "started";

export type StopResult = "not-running" | "stale-pid" | "stopped";

export type ProvisioningProblem = "incomplete" | "missing-directory" | "unregistered";

const RUN_SCRIPT = "run.sh";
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
      ? "Run hydra legacy update to restore its runner files"
      : `Drop its record with hydra legacy remove <profile> ${id}, then run hydra legacy create; hydra legacy reconcile deletes a leftover GitHub registration`;
  return new Exit(`Cannot ${operation} runner ${id}: ${PROBLEM_TEXT[problem]} (${directory})`, hint, undefined, {
    tag: "RunnerNotProvisioned",
  });
}

export async function startRunnerProcess(id: string, directory: string): Promise<StartResult> {
  const problem = provisioningProblem(directory);
  if (problem) throw notProvisioned(id, directory, problem, "start");

  const state = await pidFileState(directory, await processSnapshot());
  if (state.kind === "alive") return "running";
  if (state.kind !== "absent") await removePidFile(directory);

  const pid = await spawnRunner(id, directory);
  await writeFile(join(directory, PID_FILE), String(pid));
  return "started";
}

export async function stopRunnerProcess(id: string, directory: string): Promise<StopResult> {
  const state = await pidFileState(directory, await processSnapshot());
  if (state.kind === "absent") return "not-running";
  if (state.kind !== "alive") {
    await removePidFile(directory);
    return state.kind === "recycled" ? "stale-pid" : "not-running";
  }

  signalRunner(id, state.pid);
  if ((await awaitRunnerExit(directory, state.pid)) === "stopped") return "stopped";
  throw new Exit(
    `Runner ${id} is still shutting down`,
    `Hydra sent SIGTERM to pid ${state.pid} and its process group, which cancels a running job; check it with hydra legacy status and retry`,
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
    const child = spawn("bash", [`./${RUN_SCRIPT}`], {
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

function signalRunner(id: string, pid: number): void {
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, "SIGTERM");
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ESRCH") continue;
      throw new Exit(
        `Cannot signal runner ${id} (pid ${pid}): ${code ?? (error as Error).message}`,
        "Nothing was stopped; check who owns that process",
        undefined,
        { cause: error, tag: "RunnerSignalRefused" },
      );
    }
  }
}

async function removePidFile(directory: string): Promise<void> {
  await unlink(join(directory, PID_FILE)).catch(() => undefined);
}

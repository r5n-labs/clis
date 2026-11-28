import { realpathSync } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";

export type HostProcess = { command: string; pgid: number; pid: number };

export type ProcessState =
  | { kind: "stopped" }
  | { kind: "running"; pid: number; worker: boolean }
  | { kind: "stale"; pid: number }
  | { kind: "unproven"; pids: number[]; worker: boolean };

export type StopOutcome = "stopped" | "timeout";

const PID_FILE = ".pid";
const FIRST_PROCESS_ID = 1;
const STOP_TIMEOUT_MS = 30_000;
const STOP_POLL_MS = 200;
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(.*)$/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const LISTENER = "Listener";

export async function processSnapshot(): Promise<HostProcess[]> {
  const result = await Bun.$`ps -A -o pid= -o pgid= -o command=`.quiet().nothrow();
  if (result.exitCode !== 0) {
    throw new Exit(
      "Cannot list the host's processes with ps",
      result.stderr.toString().trim() || "Nothing was changed",
    );
  }
  return result.stdout
    .toString()
    .split("\n")
    .flatMap((line) => {
      const match = line.match(PS_LINE);
      return match ? [{ command: match[3] as string, pgid: Number(match[2]), pid: Number(match[1]) }] : [];
    });
}

export async function readPid(directory: string): Promise<number | undefined> {
  try {
    const pid = Number((await readFile(join(directory, PID_FILE), "utf-8")).trim());
    return Number.isSafeInteger(pid) && pid > FIRST_PROCESS_ID ? pid : undefined;
  } catch {
    return undefined;
  }
}

export function runnerProcessState(
  directory: string,
  pid: number | undefined,
  processes: readonly HostProcess[],
): ProcessState {
  const pattern = runnerBinaryPattern(directory);
  const owned = processes.flatMap((process) => {
    const role = process.command.match(pattern)?.[1];
    return role ? [{ ...process, role }] : [];
  });
  const worker = owned.some((process) => process.role !== LISTENER);
  const pidAlive = pid !== undefined && processes.some((process) => process.pid === pid);

  if (owned.length === 0) return pidAlive && pid !== undefined ? { kind: "stale", pid } : { kind: "stopped" };
  const proven =
    pidAlive && owned.some((process) => process.role === LISTENER) && owned.every((process) => process.pgid === pid);
  if (proven && pid !== undefined) return { kind: "running", pid, worker };

  const pids = [...new Set([...(pidAlive && pid !== undefined ? [pid] : []), ...owned.map(({ pid }) => pid)])];
  return { kind: "unproven", pids, worker };
}

export async function stopRunnerProcesses(directory: string, pid: number): Promise<StopOutcome> {
  try {
    process.kill(-pid, "SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }

  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const state = runnerProcessState(directory, pid, await processSnapshot());
    if (state.kind === "stopped") {
      await unlink(join(directory, PID_FILE)).catch(() => undefined);
      return "stopped";
    }
    await Bun.sleep(STOP_POLL_MS);
  }
  return "timeout";
}

function runnerBinaryPattern(directory: string): RegExp {
  const prefixes = [...new Set([directory, physicalPath(directory)])].map((path) =>
    path.replace(REGEX_SPECIAL, "\\$&"),
  );
  return new RegExp(`(?:^|\\s)(?:${prefixes.join("|")})/bin(?:\\.[^/\\s]+)?/Runner\\.(Listener|Worker)(?:\\s|$)`);
}

function physicalPath(directory: string): string {
  try {
    return realpathSync(directory);
  } catch {
    return directory;
  }
}

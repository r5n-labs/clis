import { readFileSync, realpathSync } from "node:fs";
import { readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { attempt, attemptAsync, Exit, errorCode, hasErrorCode } from "@r5n/cli-core";

export type HostProcess = { command: string; elapsedSeconds?: number; pgid: number; pid: number };

export type ProcessState =
  | { kind: "stopped" }
  | { kind: "running"; pid: number; worker: boolean }
  | { kind: "stale"; pid: number }
  | { kind: "unproven"; pids: number[]; worker: boolean };

export type PidFileState = { kind: "absent" } | { kind: "dead" | "recycled" | "alive"; pid: number };

export type StopOutcome = "stopped" | "timeout";

export const PID_FILE = ".pid";
export const STOP_TIMEOUT_MS = 30_000;

const FIRST_PROCESS_ID = 1;
const STOP_POLL_MS = 200;
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const LISTENER = "Listener";
const WORKER = "Worker";
const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_DAY = 86_400;
const START_TOLERANCE_MS = 2_000;
const DECIMAL_RADIX = 10;
const ELAPSED = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/;

export async function processSnapshot(): Promise<HostProcess[]> {
  const result = await Bun.$`ps -A -o pid= -o pgid= -o etime= -o command=`
    .env({ ...process.env, LC_ALL: "C" })
    .quiet()
    .nothrow();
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
      if (!match) return [];
      const elapsed = elapsedSeconds(match[3] as string);
      const process = { command: match[4] as string, pgid: Number(match[2]), pid: Number(match[1]) };
      return [elapsed === undefined ? process : { ...process, elapsedSeconds: elapsed }];
    });
}

export async function readPid(directory: string): Promise<number | undefined> {
  return validPid(await attemptAsync(async () => Number((await readFile(join(directory, PID_FILE), "utf-8")).trim())));
}

export function readPidSync(directory: string): number | undefined {
  return validPid(attempt(() => Number(readFileSync(join(directory, PID_FILE), "utf-8").trim())));
}

export function validPid(pid: number | undefined): number | undefined {
  return pid !== undefined && Number.isSafeInteger(pid) && pid > FIRST_PROCESS_ID ? pid : undefined;
}

export function pidAnswers(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === "EPERM") return true;
    if (code === "ESRCH") return false;
    throw error;
  }
}

export async function pidFileState(
  directory: string,
  processes: readonly HostProcess[],
  now = Date.now(),
): Promise<PidFileState> {
  const pid = await readPid(directory);
  if (pid === undefined) return { kind: "absent" };
  const process = processes.find((candidate) => candidate.pid === pid);
  if (!process) return { kind: "dead", pid };
  const written = await pidFileWrittenAt(directory);
  if (written === undefined) return { kind: "dead", pid };
  if (process.elapsedSeconds === undefined) return { kind: "alive", pid };
  const started = now - process.elapsedSeconds * MS_PER_SECOND;
  return { kind: started > written + START_TOLERANCE_MS ? "recycled" : "alive", pid };
}

export function runnerProcessState(
  directory: string,
  pid: number | undefined,
  processes: readonly HostProcess[],
): ProcessState {
  const owned = ownedRunnerProcesses(directory, processes);
  const worker = owned.some((process) => process.role !== LISTENER);
  const pidAlive = pid !== undefined && processes.some((process) => process.pid === pid);

  if (owned.length === 0) return pidAlive && pid !== undefined ? { kind: "stale", pid } : { kind: "stopped" };
  const proven =
    pidAlive && owned.some((process) => process.role === LISTENER) && owned.every((process) => process.pgid === pid);
  if (proven && pid !== undefined) return { kind: "running", pid, worker };

  const pids = [...new Set([...(pidAlive && pid !== undefined ? [pid] : []), ...owned.map(({ pid }) => pid)])];
  return { kind: "unproven", pids, worker };
}

export function runsJob(directory: string, processes: readonly HostProcess[]): boolean {
  return ownedRunnerProcesses(directory, processes).some((process) => process.role === WORKER);
}

export async function stopRunnerProcesses(directory: string, pid: number): Promise<StopOutcome> {
  signalGroup(pid);
  return awaitRunnerExit(directory, pid);
}

export function signalGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGTERM");
  } catch (error) {
    if (!hasErrorCode(error, "ESRCH")) throw error;
  }
}

export async function awaitRunnerExit(
  directory: string,
  pid: number,
  timeoutMs = STOP_TIMEOUT_MS,
): Promise<StopOutcome> {
  const deadline = Date.now() + timeoutMs;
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

function ownedRunnerProcesses(directory: string, processes: readonly HostProcess[]) {
  const pattern = runnerBinaryPattern(directory);
  return processes.flatMap((process) => {
    const role = process.command.match(pattern)?.[1];
    return role ? [{ ...process, role }] : [];
  });
}

async function pidFileWrittenAt(directory: string): Promise<number | undefined> {
  return attemptAsync(async () => (await stat(join(directory, PID_FILE))).mtimeMs);
}

function elapsedSeconds(text: string): number | undefined {
  const match = text.match(ELAPSED);
  if (!match) return undefined;
  const [days, hours, minutes, seconds] = [match[1], match[2], match[3], match[4]].map((part) =>
    part === undefined ? 0 : Number.parseInt(part, DECIMAL_RADIX),
  ) as [number, number, number, number];
  return days * SECONDS_PER_DAY + hours * SECONDS_PER_HOUR + minutes * SECONDS_PER_MINUTE + seconds;
}

function runnerBinaryPattern(directory: string): RegExp {
  const prefixes = [...new Set([directory, physicalPath(directory)])].map((path) =>
    path.replace(REGEX_SPECIAL, "\\$&"),
  );
  return new RegExp(`(?:^|\\s)(?:${prefixes.join("|")})/bin(?:\\.[^/\\s]+)?/Runner\\.(Listener|Worker)(?:\\s|$)`);
}

function physicalPath(directory: string): string {
  return attempt(() => realpathSync(directory)) ?? directory;
}

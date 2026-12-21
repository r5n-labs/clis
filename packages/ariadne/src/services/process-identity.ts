import { readFileSync } from "node:fs";
import { errorCode } from "@r5n/cli-core";
import { groupAlive, signalGroup } from "./process-group";

export type ProcessIdentity = { pid: number; start: string | null };
export type GroupIdentity = { pid: number; pgid: number; start: string | null };
export type GroupState = "ours" | "reused" | "members" | "empty";

const STAT_FIELD_AFTER_NAME = 19;
const LIVENESS_SIGNAL = 0;
const NO_SUCH_PROCESS = "ESRCH";
const STOP_GRACE_MS = 5000;
const POLL_MS = 50;
const PROC_ROOT = "/proc";
const UNIVERSAL_TIME = "UTC";

export function startToken(pid: number): string | null {
  return procStartToken(pid) ?? psStartToken(pid);
}

export function stableStartToken(pid: number): string | null {
  return procStartToken(pid) ?? psStartToken(pid, { TZ: UNIVERSAL_TIME });
}

export function currentProcess(): ProcessIdentity {
  return { pid: process.pid, start: startToken(process.pid) };
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, LIVENESS_SIGNAL);
    return true;
  } catch (error) {
    return errorCode(error) !== NO_SUCH_PROCESS;
  }
}

export function ownerAlive(owner: ProcessIdentity): boolean {
  if (!processAlive(owner.pid)) return false;
  if (owner.start === null) return true;
  return startToken(owner.pid) === owner.start;
}

export function groupState(group: GroupIdentity): GroupState {
  if (processAlive(group.pid)) {
    const token = startToken(group.pid);
    if (token === null || group.start === null) return "members";
    return token === group.start ? "ours" : "reused";
  }
  return groupAlive(group.pgid) ? "members" : "empty";
}

export async function stopProvenGroup(group: GroupIdentity): Promise<boolean> {
  if (group.start === null || groupState(group) !== "ours") return false;
  signalGroup(group.pgid, "SIGTERM");
  const deadline = performance.now() + STOP_GRACE_MS;
  while (groupAlive(group.pgid) && performance.now() < deadline) await Bun.sleep(POLL_MS);
  signalGroup(group.pgid, "SIGKILL");
  while (groupAlive(group.pgid)) await Bun.sleep(POLL_MS);
  return true;
}

function procStartToken(pid: number): string | null {
  try {
    const stat = readFileSync(`${PROC_ROOT}/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return fields[STAT_FIELD_AFTER_NAME] ?? null;
  } catch {
    return null;
  }
}

function psStartToken(pid: number, overrides: Record<string, string> = {}): string | null {
  try {
    const result = Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)], {
      env: { ...process.env, LC_ALL: "C", ...overrides },
      stderr: "ignore",
      stdin: "ignore",
      stdout: "pipe",
    });
    if (result.exitCode !== 0) return null;
    const token = result.stdout.toString().trim();
    return token.length === 0 ? null : token;
  } catch {
    return null;
  }
}

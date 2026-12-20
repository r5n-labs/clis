import { mock } from "bun:test";
import { appendFileSync, existsSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { PID_FILE } from "../../src/providers/processes";
import { RUNNER_LOCK_FILE, withRunnerLock } from "../../src/providers/runner-lock";
import { acquireSupervisorLock, supervisorDirectory } from "../../src/supervisor/lock";

const POLL_MS = 5;
const RUNNER_ID = "runner-1";
const GUARD_MARK = ".break";
const INSIDE = "in";

const [kind = "", directory = "", control = "", name = "", pauses = ""] = process.argv.slice(2);
const supervisor = kind === "supervisor";
const target = supervisor ? join(supervisorDirectory(directory), PID_FILE) : join(directory, RUNNER_LOCK_FILE);
const pending = new Set(pauses.split(",").filter((point) => point.length > 0));
const staging = `.${process.pid}.`;
const original = { ...fs };

function marker(point: string): string {
  return join(control, `${name}.${point}`);
}

async function pause(point: string): Promise<void> {
  if (!pending.delete(point)) return;
  writeFileSync(marker(point), "");
  while (!existsSync(marker(`${point}.go`))) await Bun.sleep(POLL_MS);
}

function isGuard(path: string): boolean {
  return path.startsWith(`${target}${GUARD_MARK}`) && !path.includes(staging);
}

mock.module("node:fs/promises", () => ({
  ...original,
  readFile: async (...args: Parameters<typeof fs.readFile>) => {
    const text = await original.readFile(...args);
    if (String(args[0]) === target) appendFileSync(marker("reads"), "+");
    return text;
  },
  unlink: async (path: string) => {
    if (path === target) await pause("lock");
    if (isGuard(path)) await pause("guard");
    return original.unlink(path);
  },
}));

async function hold(): Promise<void> {
  const inside = readdirSync(control).filter((entry) => entry.endsWith(`.${INSIDE}`));
  if (inside.length > 0) writeFileSync(marker("overlap"), `${name} entered while ${inside.join(", ")} held`);
  writeFileSync(marker("held"), "");
  writeFileSync(marker(INSIDE), "");
  while (!existsSync(marker("release"))) await Bun.sleep(POLL_MS);
  unlinkSync(marker(INSIDE));
}

async function contend(): Promise<void> {
  if (!supervisor) return withRunnerLock(RUNNER_ID, directory, hold);
  const release = await acquireSupervisorLock(directory);
  try {
    await hold();
  } finally {
    await release();
  }
}

try {
  await contend();
  writeFileSync(marker("done"), "");
} catch (error) {
  writeFileSync(marker("refused"), String((error as { _tag?: unknown })._tag ?? error));
}

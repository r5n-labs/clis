import { mock } from "bun:test";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { PID_FILE } from "../../src/providers/processes";
import { RUNNER_LOCK_FILE, withRunnerLock } from "../../src/providers/runner-lock";
import { acquireSupervisorLock, supervisorDirectory } from "../../src/supervisor/lock";

const STALL_MS = 120_000;
const STALLED = "stalled\n";
const RUNNER_ID = "runner-1";

const [kind = "", directory = "", mode = ""] = process.argv.slice(2);
const supervisor = kind === "supervisor";
const target = supervisor ? join(supervisorDirectory(directory), PID_FILE) : join(directory, RUNNER_LOCK_FILE);
const original = { ...fs };

mock.module("node:fs/promises", () => ({
  ...original,
  unlink: async (path: string) => {
    if (path !== target) return original.unlink(path);
    if (mode === "crash") process.kill(process.pid, "SIGKILL");
    process.stdout.write(STALLED);
    await Bun.sleep(STALL_MS);
  },
}));

if (supervisor) await acquireSupervisorLock(directory);
else await withRunnerLock(RUNNER_ID, directory, async () => undefined);

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { PID_FILE, pidFileState, processSnapshot } from "../providers/processes";
import {
  abandonedHolder,
  breakStaleLock,
  createExclusive,
  removeIfContent,
  type StaleRule,
} from "../providers/runner-lock";

const SUPERVISOR_DIR = "supervisor";
const PRIVATE_DIR = 0o700;
const LOCK_ATTEMPTS = 5;
const LOCK_RETRY_MS = 50;

export async function acquireSupervisorLock(home: string): Promise<() => Promise<void>> {
  const directory = join(home, SUPERVISOR_DIR);
  await mkdir(directory, { mode: PRIVATE_DIR, recursive: true });
  const path = join(directory, PID_FILE);
  const own = String(process.pid);
  const guardStale = abandonedHolder();
  const stale = supervisorStale(own, guardStale);
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) {
    if (attempt > 0) await Bun.sleep(LOCK_RETRY_MS);
    if (await createExclusive(path, own)) return async () => void (await removeIfContent(path, own));
    const state = await pidFileState(directory, await processSnapshot());
    if (state.kind === "alive" && state.pid !== process.pid) {
      throw new Exit(
        `Another supervisor already runs for ${home} (pid ${state.pid})`,
        "Stop it first, or leave it running: one supervisor looks after every runner of a home",
        undefined,
        { tag: "SupervisorRunning" },
      );
    }
    await breakStaleLock(path, stale, guardStale);
  }
  throw new Exit(
    `Cannot take the supervisor's pid file ${path}`,
    "Another supervisor kept replacing it; check for one with hydra service and retry",
    undefined,
    { tag: "SupervisorLockContended" },
  );
}

function supervisorStale(own: string, abandoned: StaleRule): StaleRule {
  return async (holder) => holder.content.trim() === own || (await abandoned(holder));
}

export function supervisorDirectory(home: string): string {
  return join(home, SUPERVISOR_DIR);
}

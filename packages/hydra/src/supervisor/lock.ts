import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { PID_FILE, pidFileState, processSnapshot } from "../providers/processes";

const SUPERVISOR_DIR = "supervisor";
const PRIVATE_DIR = 0o700;

export async function acquireSupervisorLock(home: string): Promise<() => Promise<void>> {
  const directory = join(home, SUPERVISOR_DIR);
  await mkdir(directory, { mode: PRIVATE_DIR, recursive: true });
  const state = await pidFileState(directory, await processSnapshot());
  if (state.kind === "alive" && state.pid !== process.pid) {
    throw new Exit(
      `Another supervisor already runs for ${home} (pid ${state.pid})`,
      "Stop it first, or leave it running: one supervisor looks after every runner of a home",
      undefined,
      { tag: "SupervisorRunning" },
    );
  }
  await writeFile(join(directory, PID_FILE), String(process.pid));
  return () => unlink(join(directory, PID_FILE)).catch(() => undefined);
}

export function supervisorDirectory(home: string): string {
  return join(home, SUPERVISOR_DIR);
}

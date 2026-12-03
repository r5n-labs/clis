import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const STATE_FILE = "state.json";
const LOCK_DIR = "lock";
const LOCK_WAIT_MS = 2;

export function stateFiles<State>() {
  return {
    load: (root: string): State => JSON.parse(readFileSync(join(root, STATE_FILE), "utf8")) as State,
    save: (root: string, state: State): void => {
      const path = join(root, STATE_FILE);
      writeFileSync(`${path}.tmp`, JSON.stringify(state));
      renameSync(`${path}.tmp`, path);
    },
  };
}

export function locked<T>(root: string, work: () => T): T {
  const lock = join(root, LOCK_DIR);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      Bun.sleepSync(LOCK_WAIT_MS);
    }
  }
  try {
    return work();
  } finally {
    rmdirSync(lock);
  }
}

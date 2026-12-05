import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const STATE_FILE = "state.json";
const LOCK_DIR = "lock";
const LOCK_WAIT_MS = 2;
const EXECUTABLE = 0o755;

export function stateFiles<State>(file = STATE_FILE) {
  const load = (root: string): State => JSON.parse(readFileSync(join(root, file), "utf8")) as State;
  const save = (root: string, state: State): void => {
    const path = join(root, file);
    writeFileSync(`${path}.tmp`, JSON.stringify(state));
    renameSync(`${path}.tmp`, path);
  };
  const update = (root: string, change: (state: State) => void): void =>
    locked(root, () => {
      const current = load(root);
      change(current);
      save(root, current);
    });
  return { load, save, update };
}

export function readCalls<Call>(path: string): Call[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Call);
}

export function writeShim(binary: string, script: string, root: string): void {
  writeFileSync(binary, `#!/bin/sh\nexec '${process.execPath}' '${script}' '${root}' "$@"\n`);
  chmodSync(binary, EXECUTABLE);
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

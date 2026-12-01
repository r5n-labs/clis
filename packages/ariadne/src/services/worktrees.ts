import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { ActivePointer } from "../domain/types";
import { worktreeRoots } from "./repo";
import { readActive, stateDirectory } from "./store";

const NOT_FOUND = "ENOENT";

export async function claimsElsewhere(root: string): Promise<Map<string, string>> {
  const here = canonicalPath(root);
  const claims = new Map<string, string>();
  for (const worktree of await worktreeRoots(root)) {
    if (canonicalPath(worktree) === here) continue;
    const pointer = readOtherPointer(await stateDirectory(worktree));
    if (pointer !== null && !claims.has(pointer.task)) claims.set(pointer.task, worktree);
  }
  return claims;
}

function readOtherPointer(state: string): ActivePointer | null {
  try {
    return readActive(state);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === NOT_FOUND) return resolve(path);
    throw error;
  }
}

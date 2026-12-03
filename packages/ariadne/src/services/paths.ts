import { lstatSync, type Stats, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorCode } from "@r5n/cli-core";

const ABSENT: readonly (string | undefined)[] = ["ENOENT", "ENOTDIR", "ELOOP"];

export function entryAt(path: string): Stats | null {
  return present(() => lstatSync(path));
}

export function targetAt(path: string): Stats | null {
  return present(() => statSync(path));
}

export function throughLink(root: string, path: string, known = new Map<string, boolean>()): boolean {
  const parent = dirname(path);
  if (parent === ".") return false;
  const cached = known.get(parent);
  if (cached !== undefined) return cached;
  const linked = entryAt(join(root, parent))?.isSymbolicLink() === true || throughLink(root, parent, known);
  known.set(parent, linked);
  return linked;
}

function present(read: () => Stats): Stats | null {
  try {
    return read();
  } catch (error) {
    if (ABSENT.includes(errorCode(error))) return null;
    throw error;
  }
}

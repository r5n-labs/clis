import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { errorCode } from "@r5n/cli-core";

export type Reading = { state: "absent" } | { state: "unsafe" } | { state: "text"; text: string };

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const ABSENT_CODES: readonly (string | undefined)[] = ["ENOENT", "ENOTDIR", "ELOOP"];
const ABSENT: Reading = { state: "absent" };
const UNSAFE: Reading = { state: "unsafe" };

export function isWithin(base: string, path: string): boolean {
  const within = relative(base, path);
  return !(within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within));
}

export function realPathOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch (error) {
    if (ABSENT_CODES.includes(errorCode(error))) return null;
    throw error;
  }
}

export function readInside(root: string, path: string): Reading {
  try {
    const real = realpathSync(path);
    if (!isWithin(realpathSync(root), real)) return UNSAFE;
    const stats = statSync(real);
    if (!stats.isFile() || stats.size > MAX_TEXT_BYTES) return UNSAFE;
    return { state: "text", text: readFileSync(real, "utf8") };
  } catch (error) {
    return ABSENT_CODES.includes(errorCode(error)) ? ABSENT : UNSAFE;
  }
}

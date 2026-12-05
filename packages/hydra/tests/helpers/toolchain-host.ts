import { lstatSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ToolchainFinding } from "../../src/toolchain/walk";

const GROUP_OR_OTHER_WRITABLE = 0o022;

export function openAncestors(path: string): string[] {
  const parent = dirname(path);
  if (parent === path) return [];
  const open = (lstatSync(parent).mode & GROUP_OR_OTHER_WRITABLE) !== 0;
  return [...openAncestors(parent), ...(open ? [parent] : [])];
}

export function beyondHost(findings: readonly ToolchainFinding[], openAbove: readonly string[]): ToolchainFinding[] {
  const expected = openAbove.map((path) => ({
    detail: "is writable by its group or by other users",
    fix: `Make ${path} owned by root and writable only by root, or move it out of the path Hydra runs from`,
    path,
  }));
  const reported = findings.slice(0, expected.length);
  if (!isDeepStrictEqual(reported, expected)) {
    throw new Error(`the walk must first report ${openAbove.join(", ")}, but reported ${JSON.stringify(reported)}`);
  }
  return findings.slice(expected.length);
}

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FileMode } from "../domain/source-target";
import { GIT_DIFFERENCES, git } from "../services/git-snapshot";

const REGULAR_MODE = 0o644;
const EXECUTABLE_MODE = 0o755;
const DIFF_CONCURRENCY = 8;
type SnapshotFile = { source: string; mode: FileMode };
export type FileChange = { path: string; before?: SnapshotFile; after?: SnapshotFile };

export async function changeDiffs(changes: readonly FileChange[]): Promise<string[]> {
  if (!changes.length) return [];
  const directory = mkdtempSync(join(tmpdir(), "argus-diff-"));
  try {
    const diffs: string[] = [];
    let next = 0;
    const work = async () => {
      for (let index = next++; index < changes.length; index = next++) {
        const change = changes[index];
        if (change) diffs[index] = await diff(join(directory, String(index)), change);
      }
    };
    await Promise.all(Array.from({ length: Math.min(DIFF_CONCURRENCY, changes.length) }, work));
    return diffs;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function diff(directory: string, { path, before, after }: FileChange): Promise<string> {
  for (const [side, file] of [
    ["a", before],
    ["b", after],
  ] as const) {
    mkdirSync(join(directory, side), { recursive: true });
    if (!file) continue;
    const target = join(directory, side, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.source);
    chmodSync(target, file.mode === "100755" ? EXECUTABLE_MODE : REGULAR_MODE);
  }
  return git(
    directory,
    [
      "-c",
      "core.filemode=true",
      "diff",
      "--no-index",
      "--no-prefix",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--unified=5",
      "--",
      "a",
      "b",
    ],
    GIT_DIFFERENCES,
  );
}

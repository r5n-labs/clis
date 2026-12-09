import { existsSync } from "node:fs";
import { join } from "node:path";
import { matchesAny } from "../../domain/glob";
import { plural } from "../evidence";
import { changedFilesSince, runGit, splitNul } from "../repo";
import { ARI_DIRECTORY, outsideAri } from "../store";
import { openActiveWorkspace } from "./active";

export type ScopeOptions = { staged?: boolean };
export type ScopeReport = {
  ok: boolean;
  task: string | null;
  staged: boolean;
  checked: string[];
  outside: string[];
  reason: string | null;
};

export async function checkScope(root: string, options: ScopeOptions = {}): Promise<ScopeReport> {
  const staged = options.staged ?? false;
  if (!existsSync(join(root, ARI_DIRECTORY))) {
    return { checked: [], ok: true, outside: [], reason: null, staged, task: null };
  }
  const { config, drift, task } = await openActiveWorkspace(root);
  if (task === null) {
    const reason = config.requireTask ? "config.requireTask is true, but no task is active in this worktree" : null;
    return { checked: [], ok: reason === null, outside: [], reason, staged, task: null };
  }
  const files = outsideAri(
    staged ? await stagedFiles(root) : await changedFilesSince(root, task.record.base ?? "HEAD"),
  );
  const outside = files.filter((file) => !matchesAny(file, task.contract.scope));
  const described = plural(outside.length, "changed file lies", "changed files lie");
  const unscoped =
    outside.length === 0 ? null : `${outside.length} ${described} outside the scope of "${task.contract.id}"`;
  const reason = files.length === 0 ? null : (drift ?? unscoped);
  return { checked: files, ok: reason === null, outside, reason, staged, task: task.contract.id };
}

async function stagedFiles(root: string): Promise<string[]> {
  const result = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", "-z"]);
  return splitNul(result.stdout);
}

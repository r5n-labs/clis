import { matchesAny } from "../../domain/glob";
import { plural } from "../evidence";
import { changedFilesSince, runGit } from "../repo";
import { outsideAri } from "../store";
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

const NUL = "\0";

export async function checkScope(root: string, options: ScopeOptions = {}): Promise<ScopeReport> {
  const staged = options.staged ?? false;
  const { config, task } = await openActiveWorkspace(root);
  if (task === null) {
    const reason = config.requireTask ? "config.requireTask is true, but no task is active in this worktree" : null;
    return { checked: [], ok: reason === null, outside: [], reason, staged, task: null };
  }
  const files = outsideAri(
    staged ? await stagedFiles(root) : await changedFilesSince(root, task.record.base ?? "HEAD"),
  );
  const outside = files.filter((file) => !matchesAny(file, task.contract.scope));
  const described = plural(outside.length, "changed file lies", "changed files lie");
  const reason =
    outside.length === 0 ? null : `${outside.length} ${described} outside the scope of "${task.contract.id}"`;
  return { checked: files, ok: outside.length === 0, outside, reason, staged, task: task.contract.id };
}

async function stagedFiles(root: string): Promise<string[]> {
  const result = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", "-z"]);
  return result.stdout.split(NUL).filter((path) => path.length > 0);
}

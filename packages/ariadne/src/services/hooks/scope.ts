import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { parseContract } from "../../domain/contract";
import { matchesAny } from "../../domain/glob";
import type { AriConfig } from "../../domain/types";
import { plural } from "../evidence";
import { changedFilesSince, runGit, splitNul } from "../repo";
import { ARI_DIRECTORY, contractFile, isTaskId, outsideAri, RECORD_EXTENSION, RECORD_GLOB } from "../store";
import { fileAt, statusAt } from "../task-history";
import { openActiveWorkspace } from "./active";

const DONE = "done";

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
    const finishing = staged && config.requireTask ? await finishingCommit(root, config) : null;
    if (finishing !== null) return finishing;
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

async function finishingCommit(root: string, config: AriConfig): Promise<ScopeReport | null> {
  const staged = await stagedFiles(root);
  const records = staged.filter((path) => matchesAny(path, [RECORD_GLOB]));
  const [path] = records;
  if (records.length !== 1 || path === undefined) return null;
  const id = basename(path, RECORD_EXTENSION);
  if (!isTaskId(id) || statusOf(await fileAt(root, "", path)) !== DONE) return null;
  if ((await statusAt(root, "HEAD", id)) === DONE) return null;
  const contractText = await fileAt(root, "", contractFile(id));
  if (contractText === null) return null;
  const contract = parseContract(id, contractText, config);
  const files = outsideAri(staged);
  const outside = files.filter((file) => !matchesAny(file, contract.scope));
  const described = plural(outside.length, "staged file lies", "staged files lie");
  const reason = outside.length === 0 ? null : `${outside.length} ${described} outside the scope of "${id}"`;
  return { checked: files, ok: reason === null, outside, reason, staged: true, task: id };
}

function statusOf(text: string | null): unknown {
  if (text === null) return null;
  try {
    return (JSON.parse(text) as { status?: unknown }).status ?? null;
  } catch {
    return null;
  }
}

async function stagedFiles(root: string): Promise<string[]> {
  const result = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", "-z"]);
  return splitNul(result.stdout);
}

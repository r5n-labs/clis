import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseContract } from "../../domain/contract";
import { matchesAny } from "../../domain/glob";
import { resolvePack } from "../../domain/packs";
import type { AriConfig, Contract } from "../../domain/types";
import { designArtifacts, scopedPaths } from "../ari-paths";
import { plural } from "../evidence";
import { changedFilesSince, MOVED_SUBMODULES, runGit, splitNul } from "../repo";
import { ARI_DIRECTORY, contractFile, isTaskId, listProjectPacks, RECORD_EXTENSION, RECORD_GLOB } from "../store";
import { fileAt, statusAt } from "../task-history";
import { openActiveWorkspace } from "./active";

const DONE = "done";
const NO_TASK = "config.requireTask is true, but no task is active in this worktree";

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
  if (!existsSync(join(root, ARI_DIRECTORY))) return idle(staged, null);
  const { config, drift, task } = await openActiveWorkspace(root);
  if (task === null) return withoutTask(root, config, staged);
  const changed = staged ? await stagedFiles(root) : await changedFilesSince(root, task.record.base ?? "HEAD");
  const files = scopedPaths(changed, artifactsOf(root, task.contract));
  const outside = files.filter((file) => !matchesAny(file, task.contract.scope));
  const described = plural(outside.length, "changed file lies", "changed files lie");
  const unscoped =
    outside.length === 0 ? null : `${outside.length} ${described} outside the scope of "${task.contract.id}"`;
  const reason = files.length === 0 ? null : (drift ?? unscoped);
  return { checked: files, ok: reason === null, outside, reason, staged, task: task.contract.id };
}

async function withoutTask(root: string, config: AriConfig, staged: boolean): Promise<ScopeReport> {
  if (!config.requireTask) return idle(staged, null);
  if (!staged) return idle(staged, NO_TASK);
  const files = await stagedFiles(root);
  const finishing = await finishingCommit(root, config, files);
  if (finishing !== null) return finishing;
  return idle(staged, scopedPaths(files, []).length === 0 ? null : NO_TASK);
}

function idle(staged: boolean, reason: string | null): ScopeReport {
  return { checked: [], ok: reason === null, outside: [], reason, staged, task: null };
}

async function finishingCommit(
  root: string,
  config: AriConfig,
  staged: readonly string[],
): Promise<ScopeReport | null> {
  const records = staged.filter((path) => matchesAny(path, [RECORD_GLOB]));
  const [path] = records;
  if (records.length !== 1 || path === undefined) return null;
  const id = basename(path, RECORD_EXTENSION);
  if (!isTaskId(id) || statusOf(await fileAt(root, "", path)) !== DONE) return null;
  if ((await statusAt(root, "HEAD", id)) === DONE) return null;
  const contractText = await fileAt(root, "", contractFile(id));
  if (contractText === null) return null;
  const contract = parseContract(id, contractText, config);
  const files = scopedPaths(staged, artifactsOf(root, contract));
  const outside = files.filter((file) => !matchesAny(file, contract.scope));
  const described = plural(outside.length, "staged file lies", "staged files lie");
  const reason = outside.length === 0 ? null : `${outside.length} ${described} outside the scope of "${id}"`;
  return { checked: files, ok: reason === null, outside, reason, staged: true, task: id };
}

export function artifactsOf(root: string, contract: Contract): string[] {
  try {
    return designArtifacts(resolvePack(contract.pack, listProjectPacks(root)), contract.id);
  } catch (error) {
    if (error instanceof Exit) return [];
    throw error;
  }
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
  const result = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", MOVED_SUBMODULES, "-z"]);
  return splitNul(result.stdout);
}

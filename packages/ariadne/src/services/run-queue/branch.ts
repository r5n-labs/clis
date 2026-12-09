import { readFileSync } from "node:fs";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import {
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
  withValidation,
} from "../../domain/validate";
import { writeAtomically } from "../store";
import { ancestor, git, moveRef, revision } from "./git";
import { stateHint } from "./lease-schema";
import type { RunPaths } from "./paths";
import { statusesAt } from "./tip";

export type BranchFile = { version: typeof BRANCH_VERSION; branch: string; tip: string | null; next: string | null };
export type StartRule = { tip: string; diverged: boolean; backup: string | null };

export const RUN_BRANCH_UNUSABLE = "RunBranchUnusable";

const BRANCH_VERSION = 1;
const NOT_FOUND = "ENOENT";
const NUL = "\0";
const WORKTREE_FIELD = "worktree ";
const BRANCH_FIELD = "branch ";
const HEADS = "refs/heads/";
const BACKUP_PREFIX = "refs/ari/backup/";
const DONE = "done";

export function branchRef(branch: string): string {
  return `${HEADS}${branch}`;
}

export function readBranchFile(paths: RunPaths): BranchFile | null {
  let text: string;
  try {
    text = readFileSync(paths.branch, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
  return withValidation(`run branch file ${paths.branch}`, stateHint(paths.branch), () => {
    const raw = readObject(parsedJson(text, paths.branch), "branch file", ["version", "branch", "tip", "next"]);
    const version = readPositiveInteger(raw.version, "version");
    if (version !== BRANCH_VERSION) throw new ValidationError(`version ${version} is not supported`);
    return {
      branch: readString(raw.branch, "branch"),
      next: readNullableString(raw.next, "next"),
      tip: readNullableString(raw.tip, "tip"),
      version: BRANCH_VERSION,
    };
  });
}

export function writeBranchFile(paths: RunPaths, branch: string, tip: string | null, next: string | null): void {
  const file: BranchFile = { branch, next, tip, version: BRANCH_VERSION };
  writeAtomically(paths.branch, stableStringify(file));
}

export async function checkedOutIn(root: string, branch: string): Promise<string | null> {
  const listed = await git(root, ["worktree", "list", "--porcelain", "-z"]);
  let current: string | null = null;
  for (const line of listed.stdout.split(NUL)) {
    if (line.startsWith(WORKTREE_FIELD)) current = line.slice(WORKTREE_FIELD.length);
    if (line === `${BRANCH_FIELD}${branchRef(branch)}` && current !== null) return current;
  }
  return null;
}

export async function requireUsableBranch(paths: RunPaths, root: string, branch: string): Promise<void> {
  const holder = await checkedOutIn(root, branch);
  if (holder !== null) {
    throw unusable(
      `${branch} is checked out in the worktree at ${holder}; ari moves it only while no worktree has it`,
      "Check out another branch there, or set run.branch in .ari/config.json",
    );
  }
  const current = await revision(root, branchRef(branch));
  requireUnmoved(paths, branch, current);
}

export function requireUnmoved(paths: RunPaths, branch: string, current: string | null): void {
  const file = readBranchFile(paths);
  if (file === null || file.branch !== branch || current === null || file.tip === null) return;
  if (current === file.tip || current === file.next) return;
  throw movedBranch(paths, branch, current, file.tip);
}

export function movedBranch(paths: RunPaths, branch: string, current: string, tip: string): Exit {
  return unusable(
    `${branch} points at ${current}, but ari last left it at ${tip}`,
    `Check the commits after ${tip} on ${branch}; move it back with 'git update-ref ${branchRef(branch)} ${tip}', or keep them by deleting ${paths.branch}`,
  );
}

export function unusable(message: string, hint: string): Exit {
  return new Exit(message, hint, FAILURE_EXIT_CODE, { tag: RUN_BRANCH_UNUSABLE });
}

export async function applyStartRule(
  paths: RunPaths,
  root: string,
  branch: string,
  head: string,
  run: string,
): Promise<StartRule> {
  const ref = branchRef(branch);
  const current = await revision(root, ref);
  const file = readBranchFile(paths);
  if (current !== null && file !== null && file.branch === branch && current === file.next) {
    writeBranchFile(paths, branch, current, null);
  }
  if (current === null) {
    await git(root, ["update-ref", ref, head, ""]);
    writeBranchFile(paths, branch, head, null);
    return { backup: null, diverged: false, tip: head };
  }
  const keep = (diverged: boolean): StartRule => {
    if (file === null || file.branch !== branch) writeBranchFile(paths, branch, current, null);
    return { backup: null, diverged, tip: current };
  };
  if (current === head || (await ancestor(root, head, current))) return keep(false);
  if (await ancestor(root, current, head)) {
    await moveBranch(paths, root, branch, current, head);
    return { backup: null, diverged: false, tip: head };
  }
  if (!(await squashMerged(root, current, head))) return keep(true);
  const backup = `${BACKUP_PREFIX}${run}`;
  await git(root, ["update-ref", backup, current, ""]);
  await moveBranch(paths, root, branch, current, head);
  return { backup, diverged: false, tip: head };
}

export async function moveBranch(paths: RunPaths, root: string, branch: string, from: string, to: string) {
  writeBranchFile(paths, branch, from, to);
  if (!(await moveRef(root, branchRef(branch), to, from))) {
    const now = await revision(root, branchRef(branch));
    throw movedBranch(paths, branch, now ?? "nothing", from);
  }
  writeBranchFile(paths, branch, to, null);
}

async function squashMerged(root: string, tip: string, head: string): Promise<boolean> {
  const atTip = await statusesAt(root, tip);
  const atHead = await statusesAt(root, head);
  return [...atTip].every(([id, status]) => status !== DONE || atHead.get(id) === DONE);
}

function parsedJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError(`${path} is not valid JSON`);
  }
}

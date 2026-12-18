import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorCode } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { SUCCESS } from "../repo";
import { trustReady } from "../run-queue/actions";
import { branchRef } from "../run-queue/branch";
import { git, revision } from "../run-queue/git";
import { leaseIds, readLease } from "../run-queue/lease";
import { JSON_EXTENSION, leasePath, type RunPaths } from "../run-queue/paths";
import { ACTIVE_FILE, ARI_DIRECTORY, CONFIG_PATH, STATE_DIRECTORY, TASKS_DIRECTORY } from "../store";

export type SignatureInputs = { root: string; paths: RunPaths; branch: string; diverged: boolean };

export const MISSING = "missing";
export const UNREADABLE = "unreadable";

const NO_MERGE_BASE = 1;
const LINKED_WORKTREES = "worktrees";
const PACKS_PATH = join(ARI_DIRECTORY, "packs");
const CONTRACT_EXTENSION = ".md";
const NOT_FOUND = ["ENOENT", "ENOTDIR"];

export async function watchSignature(inputs: SignatureInputs): Promise<string> {
  return sha256Hex(JSON.stringify(await signatureLines(inputs)));
}

export async function signatureLines({ branch, diverged, paths, root }: SignatureInputs): Promise<string[]> {
  const ref = branchRef(branch);
  const launch = diverged ? await mergeBase(root, ref) : await revision(root, "HEAD");
  const lines = [
    `launch ${diverged ? "merge-base" : "head"} ${launch ?? MISSING}`,
    `branch ${(await revision(root, ref)) ?? MISSING}`,
    ...activePointers(paths),
  ];
  for (const id of leaseIds(paths)) lines.push(...(await leaseLines(root, paths, id)));
  return lines;
}

async function leaseLines(root: string, paths: RunPaths, id: string): Promise<string[]> {
  const lines = [`lease ${id} ${fileDigest(leasePath(paths, id))}`];
  const lease = readableLease(paths, id);
  if (lease === null) return lines;
  const { branch, worktree } = lease;
  if (!existsSync(worktree)) return [...lines, `worktree ${id} ${MISSING}`];
  const tasks = join(worktree, ARI_DIRECTORY, TASKS_DIRECTORY);
  return [
    ...lines,
    `worktree ${id} head ${await queried(() => revision(worktree, "HEAD"))}`,
    `worktree ${id} branch ${await queried(() => revision(root, `refs/heads/${branch}`))}`,
    `worktree ${id} config ${fileDigest(join(worktree, CONFIG_PATH))}`,
    `worktree ${id} packs ${directoryDigest(join(worktree, PACKS_PATH))}`,
    `worktree ${id} contract ${fileDigest(join(tasks, `${id}${CONTRACT_EXTENSION}`))}`,
    `worktree ${id} record ${fileDigest(join(tasks, `${id}${JSON_EXTENSION}`))}`,
    `worktree ${id} trusted ${trustReady(worktree)}`,
  ];
}

async function queried(query: () => Promise<string | null>): Promise<string> {
  try {
    return (await query()) ?? MISSING;
  } catch (error) {
    if (error instanceof Exit) return UNREADABLE;
    throw error;
  }
}

function readableLease(paths: RunPaths, id: string): { branch: string; worktree: string } | null {
  try {
    return readLease(paths, id);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function mergeBase(root: string, ref: string): Promise<string | null> {
  const result = await git(root, ["merge-base", "HEAD", ref], [SUCCESS, NO_MERGE_BASE]);
  return result.exitCode === SUCCESS ? result.stdout.trim() : null;
}

function activePointers(paths: RunPaths): string[] {
  const main = `pointer . ${fileDigest(join(paths.common, STATE_DIRECTORY, ACTIVE_FILE))}`;
  const linked = join(paths.common, LINKED_WORKTREES);
  return [
    main,
    ...entries(linked).map((name) => `pointer ${name} ${fileDigest(join(linked, name, STATE_DIRECTORY, ACTIVE_FILE))}`),
  ];
}

function fileDigest(path: string): string {
  try {
    return sha256Hex(readFileSync(path));
  } catch (error) {
    return unreadableAs(error, NOT_FOUND.includes(errorCode(error) ?? "") ? MISSING : UNREADABLE);
  }
}

function directoryDigest(path: string): string {
  if (!existsSync(path)) return MISSING;
  try {
    const files = walk(path, "");
    return sha256Hex(JSON.stringify(files.map((name) => [name, fileDigest(join(path, name))])));
  } catch (error) {
    return unreadableAs(error, UNREADABLE);
  }
}

function unreadableAs(error: unknown, value: string): string {
  if (errorCode(error) === undefined) throw error;
  return value;
}

function walk(root: string, prefix: string): string[] {
  return entries(join(root, prefix)).flatMap((name) => {
    const relative = prefix.length === 0 ? name : join(prefix, name);
    return statSync(join(root, relative)).isDirectory() ? walk(root, relative) : [relative];
  });
}

function entries(path: string): string[] {
  try {
    return readdirSync(path).sort(compareStrings);
  } catch (error) {
    if (NOT_FOUND.includes(errorCode(error) ?? "")) return [];
    throw error;
  }
}

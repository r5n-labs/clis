import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { TASK_BRANCH_PREFIX } from "../../domain/config";
import { matchesAny } from "../../domain/glob";
import type { AriConfig } from "../../domain/types";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { agentHooksInstalled } from "../hooks/install";
import { FATAL, SUCCESS, splitNul } from "../repo";
import { outsideAri, readConfig } from "../store";
import { removeTrustRecord, writeTrustRecord } from "../trust/record";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import { ancestor, deleteRef, git, lastLines, revision, runLimited, taskGit } from "./git";
import type { Location } from "./location";

export type WorktreeContext = { root: string; config: AriConfig; branch: string; location: Location };
export type CreatedWorktree = { path: string; branch: string; createdBranch: boolean };
export type Removal = { removed: boolean; reason: string | null };

export const RUN_COPY_MAX_FILES = 1000;
export const RUN_COPY_MAX_BYTES = 64 * 1024 * 1024;
export const STATUS_PATH_OFFSET = 3;

const GLOB_CHARACTERS = /[*?[{]/;
const GIT_ENTRY = ".git";
const ENV_FILE = ".env";
const ENV_PREFIX = ".env.";
const NUL = "\0";
const TWO_PATH_STATUS = /^[RC]/;
const NOT_IGNORED = 1;
const WORKTREE_FIELD = "worktree ";
const BARE_FIELD = "bare";
const PRUNABLE_FIELD = "prunable";

export async function listedWorktrees(root: string): Promise<string[]> {
  const listed = await git(root, ["worktree", "list", "--porcelain", "-z"]);
  const roots: string[] = [];
  let current: string | null = null;
  for (const line of [...listed.stdout.split(NUL), ""]) {
    if (line.startsWith(WORKTREE_FIELD)) current = line.slice(WORKTREE_FIELD.length);
    else if (line === BARE_FIELD || line.startsWith(PRUNABLE_FIELD)) current = null;
    else if (line === "" && current !== null) {
      roots.push(current);
      current = null;
    }
  }
  return roots;
}

export function taskBranch(id: string): string {
  return `${TASK_BRANCH_PREFIX}${id}`;
}

export function worktreePath(context: WorktreeContext, id: string): string {
  return join(context.location.path, id);
}

export async function existingTaskBranch(context: WorktreeContext, id: string, tip: string): Promise<string | null> {
  const ref = `refs/heads/${taskBranch(id)}`;
  const current = await revision(context.root, ref);
  if (current === null) return null;
  if (await ancestor(context.root, current, tip)) {
    await deleteRef(context.root, ref, current);
    return null;
  }
  return `${taskBranch(id)} holds work that is not on ${context.branch}; merge or delete it`;
}

export async function addWorktree(context: WorktreeContext, id: string, tip: string): Promise<CreatedWorktree> {
  const path = worktreePath(context, id);
  mkdirSync(context.location.path, { recursive: true });
  await taskGit(context.root, ["worktree", "add", "--quiet", "-b", taskBranch(id), path, tip]);
  return { branch: taskBranch(id), createdBranch: true, path };
}

export async function carryFiles(context: WorktreeContext, worktree: string): Promise<string | null> {
  const hookFiles = HOOK_ADAPTERS.filter((adapter) => agentHooksInstalled(context.root, adapter)).map(
    (adapter) => adapter.file,
  );
  const walked = walkCopies(context, context.config.run.copy);
  if (typeof walked === "string") return walked;
  const candidates = [...new Set([...hookFiles, ...walked])].filter(
    (path) => !isEnvFile(path) || context.config.run.copy.includes(path),
  );
  const present = candidates.filter((path) => regularFile(join(context.root, path)));
  const ignoredHere = await ignoredPaths(context.root, present);
  const carried = present.filter((path) => ignoredHere.has(path) && !existsSync(join(worktree, path)));
  const ignoredThere = await ignoredPaths(worktree, carried);
  const exposed = carried.find((path) => !ignoredThere.has(path));
  if (exposed !== undefined) return `${exposed} is ignored in ${context.root} but not on ${context.branch}`;
  for (const path of carried) {
    const target = join(worktree, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(context.root, path), target);
    chmodSync(target, statSync(join(context.root, path)).mode);
  }
  return null;
}

export function carryTrust(context: WorktreeContext, worktree: string): "carried" | "not-needed" | "waiting" {
  removeTrustRecord(worktree);
  const config = readConfig(worktree);
  const here = trustStatus(worktree, config);
  if (!needsTrust(here)) return "not-needed";
  const launch = trustStatus(context.root, context.config);
  if (launch.state === "trusted" && launch.trustedSha256 === here.sha256) {
    writeTrustRecord(worktree, here.sha256);
    return "carried";
  }
  return trustedByEnvironment() ? "not-needed" : "waiting";
}

export async function runSetup(context: WorktreeContext, worktree: string): Promise<string | null> {
  const seconds = context.config.checkTimeoutSeconds;
  for (const [index, argv] of context.config.run.setup.entries()) {
    const source = `run.setup[${index}] (${argv.join(" ")})`;
    const ran = await runLimited(worktree, argv, seconds);
    if (!ran.started) return `${source} could not start: ${ran.tail}`;
    const tail = ran.tail.length === 0 ? "" : `: ${ran.tail}`;
    if (ran.timedOut) return `${source} did not finish within ${seconds} seconds${tail}`;
    if (ran.exitCode !== SUCCESS) return `${source} exited with ${ran.exitCode}${tail}`;
  }
  const left = outsideAri(await changedPaths(worktree));
  return left.length === 0 ? null : `run.setup left changes that git does not ignore: ${left.join(", ")}`;
}

export async function changedPaths(worktree: string): Promise<string[]> {
  return (await statusEntries(worktree)).map((entry) => entry.slice(STATUS_PATH_OFFSET));
}

export async function statusEntries(worktree: string): Promise<string[]> {
  const status = await taskGit(worktree, ["status", "--porcelain", "-z", "--untracked-files=all"]);
  const fields = splitNul(status.stdout);
  const entries: string[] = [];
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index] ?? "";
    entries.push(field);
    if (TWO_PATH_STATUS.test(field)) index++;
  }
  return entries;
}

export async function removeWorktree(root: string, worktree: string): Promise<Removal> {
  if (!existsSync(worktree)) {
    await taskGit(root, ["worktree", "prune"]);
    return { reason: null, removed: true };
  }
  const result = await taskGit(root, ["worktree", "remove", worktree], [SUCCESS, NOT_IGNORED, FATAL]);
  if (result.exitCode === SUCCESS) return { reason: null, removed: true };
  return { reason: lastLines(result.stderr || result.stdout, 1), removed: false };
}

export async function deleteTaskBranch(context: WorktreeContext, id: string): Promise<void> {
  const ref = `refs/heads/${taskBranch(id)}`;
  const head = await revision(context.root, ref);
  if (head === null) return;
  if (await ancestor(context.root, head, `refs/heads/${context.branch}`)) await deleteRef(context.root, ref, head);
}

function walkCopies(context: WorktreeContext, globs: readonly string[]): string[] | string {
  const found = new Set<string>();
  const budget = { bytes: 0 };
  for (const glob of globs) {
    const prefix = literalPrefix(glob);
    const start = join(context.root, prefix);
    const problem = walk(context, start, glob, found, budget);
    if (problem !== null) return problem;
  }
  return [...found];
}

function walk(
  context: WorktreeContext,
  path: string,
  glob: string,
  found: Set<string>,
  budget: { bytes: number },
): string | null {
  const stats = lstatOrNull(path);
  if (stats === null) return null;
  const name = relative(context.root, path).split(sep).join("/");
  if (stats.isDirectory()) {
    if (path.endsWith(`${sep}${GIT_ENTRY}`) || path === context.location.path) return null;
    for (const entry of readdirSync(path)) {
      const problem = walk(context, join(path, entry), glob, found, budget);
      if (problem !== null) return problem;
    }
    return null;
  }
  if (!stats.isFile() || !matchesAny(name, [glob]) || found.has(name)) return null;
  found.add(name);
  budget.bytes += stats.size;
  if (found.size > RUN_COPY_MAX_FILES) return `run.copy matches more than ${RUN_COPY_MAX_FILES} files`;
  if (budget.bytes > RUN_COPY_MAX_BYTES) return `run.copy matches more than ${RUN_COPY_MAX_BYTES} bytes`;
  return null;
}

function literalPrefix(glob: string): string {
  const segments = glob.split("/");
  const literal = segments.findIndex((segment) => GLOB_CHARACTERS.test(segment));
  return (literal === -1 ? segments.slice(0, -1) : segments.slice(0, literal)).join("/");
}

async function ignoredPaths(root: string, paths: readonly string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const stdin = `${paths.join(NUL)}${NUL}`;
  const result = await taskGit(root, ["check-ignore", "-z", "--stdin"], [SUCCESS, NOT_IGNORED], stdin);
  return new Set(splitNul(result.stdout));
}

function isEnvFile(path: string): boolean {
  const name = path.split("/").at(-1) ?? "";
  return name === ENV_FILE || name.startsWith(ENV_PREFIX);
}

function regularFile(path: string): boolean {
  return lstatOrNull(path)?.isFile() === true;
}

function lstatOrNull(path: string) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

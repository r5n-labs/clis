import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { entryAt } from "../paths";
import { gitPath } from "../repo";
import { BASE_WORKTREE_PREFIX, INDEX_DIRECTORY_PREFIX, indexDirectoryPrefix } from "../temporary";
import { type DoctorCheck, pass, quote, warn } from "./result";

export type Leftover = { path: string; kind: "base worktree" | "temporary index"; ageMs: number };

const SECONDS_PER_HOUR = 3600;
const MILLISECONDS_PER_SECOND = 1000;

const LEFTOVER_AGE_MS = SECONDS_PER_HOUR * MILLISECONDS_PER_SECOND;

const NAME = "temporary files";
const WORKTREE_LINK = ".git";
const ADMIN_LINK = "gitdir";
const PRUNE_COMMAND = "git worktree prune";

export async function checkLeftovers(root: string, now: number = Date.now()): Promise<DoctorCheck> {
  const found = await findLeftovers(root, now);
  if (found.length === 0) return pass(NAME, "no leftover ari-base-* or ari-index-* directory older than one hour");
  const names = found.map((leftover) => `${leftover.path} (${leftover.kind}, ${hours(leftover.ageMs)} old)`);
  const commands = found.map(removalCommand);
  const prune = found.some((leftover) => leftover.kind === "base worktree") ? [PRUNE_COMMAND] : [];
  return warn(
    NAME,
    `${found.length} directory(ies) left behind by an interrupted run: ${names.join("; ")}`,
    [...commands, ...prune].join(" && "),
  );
}

function removalCommand({ kind, path }: Leftover): string {
  const linked = kind === "base worktree" && entryAt(join(path, WORKTREE_LINK))?.isFile() === true;
  return linked ? `git worktree remove --force ${quote(path)}` : `rm -r ${quote(path)}`;
}

async function findLeftovers(root: string, now: number): Promise<Leftover[]> {
  const directory = tmpdir();
  const indexPrefix = indexDirectoryPrefix(root);
  const registered = await registeredWorktrees(root);
  return listNames(directory).flatMap((name): Leftover[] => {
    const path = join(directory, name);
    const age = ageOf(path, now);
    if (age === null || age < LEFTOVER_AGE_MS) return [];
    if (name.startsWith(indexPrefix)) return [{ ageMs: age, kind: "temporary index", path }];
    const base = name.startsWith(BASE_WORKTREE_PREFIX) && registered.has(canonical(path));
    return base ? [{ ageMs: age, kind: "base worktree", path }] : [];
  });
}

async function registeredWorktrees(root: string): Promise<ReadonlySet<string>> {
  try {
    const admin = canonical(await gitPath(root, "worktrees"));
    return new Set(readdirSync(admin).flatMap((name) => linkedDirectory(join(admin, name))));
  } catch {
    return new Set();
  }
}

function linkedDirectory(admin: string): string[] {
  try {
    const link = readFileSync(join(admin, ADMIN_LINK), "utf8").trim();
    return [canonical(dirname(resolve(admin, link)))];
  } catch {
    return [];
  }
}

function listNames(directory: string): string[] {
  try {
    return readdirSync(directory).filter(
      (name) => name.startsWith(BASE_WORKTREE_PREFIX) || name.startsWith(INDEX_DIRECTORY_PREFIX),
    );
  } catch {
    return [];
  }
}

function ageOf(path: string, now: number): number | null {
  try {
    const stats = statSync(path);
    return stats.isDirectory() ? now - stats.mtimeMs : null;
  } catch {
    return null;
  }
}

function canonical(path: string): string {
  return existsSync(path) ? realpathSync(path) : path;
}

function hours(ms: number): string {
  const count = Math.floor(ms / LEFTOVER_AGE_MS);
  return count < 1 ? "under an hour" : count === 1 ? "1 hour" : `${count} hours`;
}

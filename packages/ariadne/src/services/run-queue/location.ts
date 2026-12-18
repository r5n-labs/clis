import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { DEFAULT_RUN_WORKTREES } from "../../domain/config";
import { withLock } from "../record-lock";
import { SUCCESS, worktreeRoots } from "../repo";
import { ARI_DIRECTORY } from "../store";
import { git } from "./git";
import { canonical, type RunPaths, runLockPath } from "./paths";
import { isFileError } from "./task-view";

export type Location = { path: string; relative: string | null; isDefault: boolean };

export const RUN_WORKTREES_LOCATION = "RunWorktreesLocation";

const HOME_PREFIX = "~/";
const EXCLUDE_LINE = `/${DEFAULT_RUN_WORKTREES}/`;
const EXCLUDE_FILE = join("info", "exclude");
const EXCLUDE_LOCK = "exclude";
const NOT_IGNORED = 1;
const LINE_BREAK = "\n";
const LOCATION_HINT =
  "Set run.worktrees in .ari/config.json to an ignored directory of the main checkout, such as .ari-worktrees";
const UNMADE_HINT =
  "Restore the directory that holds it (mount its volume again), or set run.worktrees in .ari/config.json to a directory that ari can create, then run 'ari run --all' again";
const MAX_LINK_HOPS = 40;

export function resolveLocation(paths: RunPaths, setting: string): Location {
  const home = process.env.HOME === undefined || process.env.HOME === "" ? homedir() : process.env.HOME;
  const expanded = setting.startsWith(HOME_PREFIX) ? join(home, setting.slice(HOME_PREFIX.length)) : setting;
  const path = realPathOf(isAbsolute(expanded) ? expanded : join(paths.mainCheckout, expanded));
  const inside = within(paths.mainCheckout, path);
  return {
    isDefault: setting === DEFAULT_RUN_WORKTREES,
    path,
    relative: inside ? relative(paths.mainCheckout, path).split(sep).join("/") : null,
  };
}

export function insideLocation(location: Location, path: string): boolean {
  return within(location.path, canonical(path)) && canonical(path) !== location.path;
}

export async function requireUsableLocation(paths: RunPaths, location: Location): Promise<void> {
  const problem = await locationProblem(paths, location);
  if (problem === null) return;
  throw new Exit(`run.worktrees ${location.path} ${problem}`, LOCATION_HINT, FAILURE_EXIT_CODE, {
    tag: RUN_WORKTREES_LOCATION,
  });
}

export async function ensureExcluded(paths: RunPaths, location: Location): Promise<void> {
  if (!location.isDefault || (await ignored(paths.mainCheckout, `${DEFAULT_RUN_WORKTREES}/`))) return;
  const exclude = join(paths.common, EXCLUDE_FILE);
  withLock(runLockPath(paths, EXCLUDE_LOCK), "the run's info/exclude line", () => {
    const text = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    if (text.split(LINE_BREAK).includes(EXCLUDE_LINE)) return;
    mkdirSync(dirname(exclude), { recursive: true });
    const separator = text.length === 0 || text.endsWith(LINE_BREAK) ? "" : LINE_BREAK;
    appendFileSync(exclude, `${separator}${EXCLUDE_LINE}${LINE_BREAK}`);
  });
}

async function locationProblem(paths: RunPaths, location: Location): Promise<string | null> {
  const { path } = location;
  if (within(paths.common, path)) return `lies inside the git directory ${paths.common}`;
  const worktrees = (await worktreeRoots(paths.mainCheckout)).map(canonical);
  const ari = worktrees.find((root) => within(join(root, ARI_DIRECTORY), path));
  if (ari !== undefined) return `lies inside ${join(ari, ARI_DIRECTORY)}, which ari's own rules guard`;
  const linked = worktrees.find((root) => root !== paths.mainCheckout && within(root, path));
  if (linked !== undefined) return `lies inside the linked worktree ${linked}`;
  const temporary = canonical(tmpdir());
  if (location.relative === null && within(temporary, path)) {
    return `lies under the temporary directory ${temporary}, which the system may clean`;
  }
  if (location.relative === null) return null;
  const tracked = await git(paths.mainCheckout, ["ls-files", "-z", "--", location.relative || "."]);
  if (tracked.stdout.length > 0) return "holds files that git tracks";
  if (location.isDefault) return null;
  return (await ignored(paths.mainCheckout, `${location.relative}/`)) ? null : "is not ignored by git";
}

async function ignored(root: string, path: string): Promise<boolean> {
  const result = await git(root, ["check-ignore", "-q", "--", path], [SUCCESS, NOT_IGNORED]);
  return result.exitCode === SUCCESS;
}

function within(parent: string, path: string): boolean {
  return path === parent || path.startsWith(`${parent}${sep}`);
}

export function realPathOf(path: string): string {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(realPathOf(parent), basename(absolute));
}

export function linkedPathOf(path: string): string {
  return followedPath(path, 0);
}

export function createLocation(location: string): void {
  try {
    mkdirSync(location, { recursive: true });
  } catch (error) {
    if (!isFileError(error)) throw error;
    throw new Exit(
      `the worktree location ${location} cannot be created: ${error.message}`,
      UNMADE_HINT,
      FAILURE_EXIT_CODE,
      { cause: error, tag: RUN_WORKTREES_LOCATION },
    );
  }
}

function followedPath(path: string, hops: number): string {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const target = hops < MAX_LINK_HOPS ? linkTarget(absolute) : null;
  if (target !== null) return followedPath(resolve(dirname(absolute), target), hops + 1);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(followedPath(parent, hops), basename(absolute));
}

function linkTarget(path: string): string | null {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null;
  } catch {
    return null;
  }
}

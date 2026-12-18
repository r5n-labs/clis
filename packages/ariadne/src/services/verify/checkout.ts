import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { plural } from "../evidence";
import { targetAt } from "../paths";
import { CONFIG_UNSET, gitPath, runGit, SUCCESS, splitNul, treeHash } from "../repo";

export type CheckoutState = Record<StatePart, string>;
export type Disturbance = { task: string; check: string };
export type CheckoutGuard = { start: CheckoutState | null; disturbance: Disturbance | null };

type StatePart = "head" | "configuration" | "ignoreRules" | "index" | "tree";

const PART_NAMES: Record<Exclude<StatePart, "tree">, string> = {
  configuration: "the git configuration",
  head: "HEAD",
  ignoreRules: "the ignore rules",
  index: "the index",
};
const PARTS = Object.keys(PART_NAMES) as (keyof typeof PART_NAMES)[];
const MISSING = 1;
const NO_EXCLUDES: readonly string[] = [];
const EXCLUDE_FILE = "info/exclude";
const UNTRACKED_IGNORE_FILES = ":(glob)**/.gitignore";
const EXCLUDE_STANDARD: readonly string[] = ["--exclude-standard"];
const NONE_IGNORED = 1;
const CURRENT_DIRECTORY = ".";
const GLOBAL_IGNORE_FILE = ["git", "ignore"];
const SHOWN_PATHS = 3;
const ABSENT_FILE = "absent";
const NOT_A_FILE = "not a file";
const SEPARATOR = "\0";

export function checkoutGuard(): CheckoutGuard {
  return { disturbance: null, start: null };
}

export async function checkoutState(root: string): Promise<CheckoutState> {
  const commit = await runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], {
    allowedExitCodes: [SUCCESS, MISSING],
  });
  const symbolic = await runGit(root, ["symbolic-ref", "--quiet", "HEAD"], { allowedExitCodes: [SUCCESS, MISSING] });
  const configuration = await runGit(root, ["config", "--list", "--show-origin", "-z"], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  const index = await runGit(root, ["ls-files", "--stage", "-z"]);
  return {
    configuration: sha256Hex(configuration.stdout),
    head: `${commit.stdout.trim()} ${symbolic.stdout.trim()}`,
    ignoreRules: await ignoreRules(root),
    index: sha256Hex(index.stdout),
    tree: await treeHash(root, NO_EXCLUDES),
  };
}

export async function checkoutChange(root: string, start: CheckoutState): Promise<string | null> {
  const now = await checkoutState(root).catch((error: unknown) =>
    error instanceof Error ? error.message : String(error),
  );
  if (typeof now === "string") return `git can no longer read it: ${now}`;
  const parts = PARTS.filter((part) => start[part] !== now[part]).map((part) => PART_NAMES[part]);
  const paths = start.tree === now.tree ? [] : await changedPaths(root, start.tree, now.tree);
  const changes = [...parts, ...paths];
  return changes.length === 0 ? null : changes.join(", ");
}

async function ignoreRules(root: string): Promise<string> {
  const untracked = (await untrackedIgnoreFiles(root)).sort(compareStrings).map((path) => join(root, path));
  const sources = [await gitPath(root, EXCLUDE_FILE), await globalIgnoreFile(root), ...untracked];
  return sha256Hex(sources.map((path) => `${path}${SEPARATOR}${contentHash(path)}`).join(SEPARATOR));
}

async function untrackedIgnoreFiles(root: string): Promise<string[]> {
  const listed = async (flags: readonly string[]): Promise<string[]> =>
    splitNul((await runGit(root, ["ls-files", "--others", ...flags, "-z", "--", UNTRACKED_IGNORE_FILES])).stdout);
  const visible = await listed(EXCLUDE_STANDARD);
  const ignored = await listed(["--ignored", ...EXCLUDE_STANDARD]);
  return [...visible, ...(await outsideIgnoredDirectories(root, ignored))];
}

async function outsideIgnoredDirectories(root: string, files: readonly string[]): Promise<string[]> {
  const directories = [...new Set(files.map((path) => dirname(path)).filter((path) => path !== CURRENT_DIRECTORY))];
  if (directories.length === 0) return [...files];
  const checked = await runGit(root, ["check-ignore", "-z", "--stdin"], {
    allowedExitCodes: [SUCCESS, NONE_IGNORED],
    stdin: directories.join(SEPARATOR),
  });
  const ignored = new Set(checked.exitCode === SUCCESS ? splitNul(checked.stdout) : []);
  return files.filter((path) => !ignored.has(dirname(path)));
}

async function globalIgnoreFile(root: string): Promise<string> {
  const configured = await runGit(root, ["config", "--type=path", "--get", "core.excludesFile"], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  const path = configured.stdout.trim();
  if (path.length > 0) return resolve(root, path);
  const xdg = process.env.XDG_CONFIG_HOME ?? "";
  const configHome = xdg.length > 0 ? xdg : join(process.env.HOME ?? homedir(), ".config");
  return join(configHome, ...GLOBAL_IGNORE_FILE);
}

function contentHash(path: string): string {
  const stats = targetAt(path);
  if (stats === null) return ABSENT_FILE;
  return stats.isFile() ? sha256Hex(readFileSync(path)) : NOT_A_FILE;
}

async function changedPaths(root: string, before: string, after: string): Promise<string[]> {
  const listed = await runGit(root, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", before, after]);
  const paths = splitNul(listed.stdout);
  const hidden = paths.length - SHOWN_PATHS;
  const shown = paths.slice(0, SHOWN_PATHS);
  return hidden > 0 ? [...shown, `${hidden} more ${plural(hidden, "path", "paths")}`] : shown;
}

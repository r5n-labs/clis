import {
  copyFileSync,
  type Dirent,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, sep } from "node:path";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { importedPaths } from "../../domain/instruction-imports";
import { entryAt } from "../paths";
import { type GitRunner, splitNul } from "../repo";
import { REPOSITORY } from "./copy-git";
import { type ChangeSide, changedManifests, isLauncher, isPresent, isRegularFile } from "./copy-launchers";

export const WITHHELD_SUFFIX = ".ari-withheld";

type Change = { path: string; base: ChangeSide; snapshot: ChangeSide };
type Staged = { mode: string; oid: string; path: string };
type Rename = { from: string; to: string };
type Copy = {
  git: GitRunner;
  directory: string;
  base: string;
  changes: ReadonlyMap<string, readonly Change[]>;
  manifests: ReadonlySet<string>;
  atBase: Set<string>;
  renames: Rename[];
  staged: readonly Staged[];
};

const NORMALISATION_FORM = "NFC";
const CLAUDE_DIRECTORY = ".claude";
const AGENT_CONFIG_NAMES = foldedSet([
  ".agents",
  CLAUDE_DIRECTORY,
  ".codex",
  ".gemini",
  ".mcp.json",
  ".opencode",
  "opencode.json",
  "opencode.jsonc",
]);
const ENVIRONMENT_NAME = ".env";
const INSTRUCTION_NAMES = foldedSet(["AGENTS.md", "AGENTS.override.md", "CLAUDE.local.md", "CLAUDE.md", "GEMINI.md"]);
const CLAUDE_DIRECTORY_INSTRUCTIONS = foldedSet(["AGENTS.md", "CLAUDE.md"]);
const CLAUDE_RULES_DIRECTORY = "rules";
const RULE_EXTENSION = ".md";
const ATTRIBUTES_FILE = ".gitattributes";
const NAME_TOO_LONG = "ENAMETOOLONG";
const RAW_FIELDS_PER_CHANGE = 2;
const NUL = "\0";

export function requireCopyOutside(root: string): void {
  const temporary = realpathSync(tmpdir());
  const within = relative(realpathSync(root), temporary);
  if (within === ".." || within.startsWith(`..${sep}`)) return;
  throw new Exit(
    `Cannot prepare the review copy: the temporary directory ${temporary} is inside the repository, so the copy would sit below the files that it is meant to be apart from`,
    "Set TMPDIR to a directory outside the repository, then run the review again",
    FAILURE_EXIT_CODE,
    { tag: "ReviewCopyInsideRepository" },
  );
}

export async function withholdAgentConfig(
  git: GitRunner,
  directory: string,
  base: string,
  snapshot: string,
): Promise<void> {
  const changes = await changesBetween(git, directory, base, snapshot);
  const staged = await stagedFiles(git, directory);
  const folded = changes.map((change) => ({ ...change, folded: foldName(change.path) }));
  const copy: Copy = {
    atBase: new Set(),
    base,
    changes: Map.groupBy(changes, ({ path }) => foldName(path)),
    directory,
    git,
    manifests: await changedManifests(git, directory, folded),
    renames: [],
    staged,
  };
  withholdWithin(copy, "", false);
  const touched = changes.filter((change) => isRegularFile(change.base)).map(({ path }) => path);
  const moved = movedFiles(copy).filter(({ path }) => !copy.changes.has(foldName(path)));
  const kept = [...touched, ...moved.map(({ path }) => path)].filter((path) => isKeptAtBasePath(copy, path));
  await restore(copy, kept);
  await withholdImported(copy);
  await keepStoredContent(copy);
  await git(directory, ["add", "--all", "--force", "--sparse", "--", "."]);
}

async function changesBetween(git: GitRunner, directory: string, base: string, snapshot: string): Promise<Change[]> {
  const raw = await git(directory, ["diff", "--raw", "-z", "--no-renames", "--no-abbrev", base, snapshot, "--"]);
  const fields = splitNul(raw.stdout);
  return fields.flatMap((field, index) => {
    if (index % RAW_FIELDS_PER_CHANGE !== 0) return [];
    const [baseMode = "", mode = "", baseOid = "", oid = ""] = field.slice(1).split(" ");
    return [{ base: { mode: baseMode, oid: baseOid }, path: fields[index + 1] ?? "", snapshot: { mode, oid } }];
  });
}

async function stagedFiles(git: GitRunner, directory: string): Promise<Staged[]> {
  const listed = await git(directory, ["ls-files", "--stage", "-z"]);
  return splitNul(listed.stdout).map((entry) => {
    const tab = entry.indexOf("\t");
    const [mode = "", oid = ""] = entry.slice(0, tab).split(" ");
    return { mode, oid, path: entry.slice(tab + 1) };
  });
}

function withholdWithin(copy: Copy, parent: string, configured: boolean): void {
  for (const entry of readdirSync(join(copy.directory, parent), { withFileTypes: true })) {
    const path = posix.join(parent, entry.name);
    if (isLeftOut(entry.name)) {
      rmSync(join(copy.directory, path), { force: true, recursive: true });
      continue;
    }
    const config = AGENT_CONFIG_NAMES.has(foldName(entry.name));
    if (entry.isDirectory()) withholdWithin(copy, path, configured || config);
    const untrusted = configured || entry.isSymbolicLink() || copy.changes.has(foldName(path));
    if (config || (isKeptAtBase(copy, path, entry) && untrusted)) withhold(copy, path);
  }
}

function isInstructionName(entry: Dirent): boolean {
  return INSTRUCTION_NAMES.has(foldName(entry.name));
}

function isKeptAtBase(copy: Copy, path: string, entry: Dirent): boolean {
  return isInstructionName(entry) || isLauncher(foldName(path), entry.isSymbolicLink(), copy.manifests);
}

function isLeftOut(name: string): boolean {
  const folded = foldName(name);
  return folded === ENVIRONMENT_NAME || folded.startsWith(`${ENVIRONMENT_NAME}.`);
}

function withhold(copy: Copy, path: string): void {
  const withheld = `${path}${WITHHELD_SUFFIX}`;
  if (entryAt(join(copy.directory, withheld)) !== null) {
    throw new Exit(
      `Cannot prepare the review copy: the repository has both "${path}" and "${withheld}", so the first cannot be renamed`,
      `Rename "${withheld}", then run the review again`,
      FAILURE_EXIT_CODE,
      { tag: "ReviewCopyNameTaken" },
    );
  }
  renameSync(join(copy.directory, path), join(copy.directory, withheld));
  copy.renames.push({ from: path, to: withheld });
}

async function restore(copy: Copy, paths: readonly string[]): Promise<void> {
  const wanted = paths.filter(
    (path) =>
      !copy.atBase.has(foldName(path)) &&
      parentsAreDirectories(copy, path) &&
      entryAt(join(copy.directory, path)) === null,
  );
  if (wanted.length === 0) return;
  for (const path of wanted) copy.atBase.add(foldName(path));
  keepAttributes(copy, wanted);
  await copy.git(
    copy.directory,
    [
      "--literal-pathspecs",
      "restore",
      `--source=${copy.base}`,
      "--worktree",
      "--pathspec-from-file=-",
      "--pathspec-file-nul",
    ],
    { stdin: nulTerminated(wanted) },
  );
}

function keepAttributes(copy: Copy, restored: readonly string[]): void {
  for (const { path, to } of movedFiles(copy)) {
    const parent = posix.dirname(path);
    if (foldName(posix.basename(path)) !== ATTRIBUTES_FILE) continue;
    if (!restored.some((file) => file.startsWith(`${parent}/`))) continue;
    mkdirSync(join(copy.directory, parent), { recursive: true });
    copyFileSync(join(copy.directory, to), join(copy.directory, path));
  }
}

async function withholdImported(copy: Copy): Promise<void> {
  const reading = instructionFiles(copy.directory, "");
  const followed = new Set<string>();
  for (const file of reading) {
    for (const target of importTargets(copy.directory, file)) {
      if (followed.has(target)) continue;
      followed.add(target);
      await holdAtBase(copy, target);
      if (entryAt(join(copy.directory, target))?.isFile()) reading.push(target);
    }
  }
}

function instructionFiles(directory: string, parent: string): string[] {
  return readdirSync(join(directory, parent), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(parent, entry.name);
    if (entry.isDirectory()) return instructionFiles(directory, path);
    const loaded = isInstructionName(entry) || isInstructionPath(path);
    return entry.isFile() && loaded ? [path] : [];
  });
}

function importTargets(directory: string, file: string): string[] {
  return importedPaths(readFileSync(join(directory, file), "utf8"))
    .map((path) => posix.join(posix.dirname(file), path))
    .filter((target) => {
      const [first] = target.split("/");
      return first !== "." && first !== ".." && first !== REPOSITORY && !target.endsWith("/");
    })
    .filter((target) => foldName(posix.basename(target)) !== ATTRIBUTES_FILE)
    .filter((target) => canBeNamed(join(directory, target)));
}

function canBeNamed(path: string): boolean {
  try {
    entryAt(path);
    return true;
  } catch (error) {
    if (errorCode(error) === NAME_TOO_LONG) return false;
    throw error;
  }
}

async function holdAtBase(copy: Copy, target: string): Promise<void> {
  const link = prefixes(target).find((path) => entryAt(join(copy.directory, path))?.isSymbolicLink());
  if (link !== undefined) withhold(copy, link);
  if (copy.atBase.has(foldName(target))) return;
  const changes = copy.changes.get(foldName(target)) ?? [];
  for (const { path, snapshot } of changes) {
    if (isPresent(snapshot) && entryAt(join(copy.directory, path)) !== null) withhold(copy, path);
  }
  const restorable = changes.filter((change) => isRegularFile(change.base) && isImportable(change.path));
  const paths = restorable.map(({ path }) => path);
  await restore(copy, paths);
}

async function keepStoredContent(copy: Copy): Promise<void> {
  const moved = movedFiles(copy);
  if (moved.length === 0) return;
  await copy.git(copy.directory, ["update-index", "-z", "--index-info"], {
    stdin: nulTerminated(moved.map(({ mode, oid, to }) => `${mode} ${oid}\t${to}`)),
  });
  await copy.git(copy.directory, ["checkout-index", "--force", "--index", "-z", "--stdin"], {
    stdin: nulTerminated(moved.map(({ to }) => to)),
  });
}

function movedFiles(copy: Copy): (Staged & { to: string })[] {
  return copy.staged.flatMap((file) => {
    const to = copy.renames.reduce(
      (path, rename) =>
        path === rename.from || path.startsWith(`${rename.from}/`)
          ? `${rename.to}${path.slice(rename.from.length)}`
          : path,
      file.path,
    );
    const regular = to !== file.path && isRegularFile(file);
    return regular && entryAt(join(copy.directory, to))?.isFile() ? [{ ...file, to }] : [];
  });
}

function isInstructionPath(path: string): boolean {
  const parents = path.split("/").map(foldName);
  const name = parents.pop() ?? "";
  if (parents.some(isLeftOut)) return false;
  const configured = parents.findIndex((parent) => AGENT_CONFIG_NAMES.has(parent));
  if (configured === -1) return INSTRUCTION_NAMES.has(name);
  const [directory, ...within] = parents.slice(configured);
  if (directory !== CLAUDE_DIRECTORY || within.some((parent) => AGENT_CONFIG_NAMES.has(parent))) return false;
  if (within.length === 0) return CLAUDE_DIRECTORY_INSTRUCTIONS.has(name);
  return within[0] === CLAUDE_RULES_DIRECTORY && name.endsWith(RULE_EXTENSION);
}

function isLauncherPath(copy: Copy, path: string): boolean {
  const parents = path.split("/").map(foldName).slice(0, -1);
  const configures = parents.some((parent) => AGENT_CONFIG_NAMES.has(parent) || isLeftOut(parent));
  return !configures && isLauncher(foldName(path), false, copy.manifests);
}

function isKeptAtBasePath(copy: Copy, path: string): boolean {
  return isInstructionPath(path) || isLauncherPath(copy, path);
}

function isImportable(path: string): boolean {
  const configures = path.split("/").some((part) => AGENT_CONFIG_NAMES.has(foldName(part)) || isLeftOut(part));
  return !configures || isInstructionPath(path);
}

function parentsAreDirectories(copy: Copy, path: string): boolean {
  return prefixes(path)
    .slice(0, -1)
    .every((parent) => entryAt(join(copy.directory, parent))?.isDirectory() !== false);
}

function prefixes(path: string): string[] {
  const parts = path.split("/");
  return parts.map((_, depth) => parts.slice(0, depth + 1).join("/"));
}

function nulTerminated(entries: readonly string[]): string {
  return `${entries.join(NUL)}${NUL}`;
}

function foldName(name: string): string {
  return name.normalize(NORMALISATION_FORM).toUpperCase().toLowerCase();
}

function foldedSet(names: readonly string[]): ReadonlySet<string> {
  return new Set(names.map(foldName));
}

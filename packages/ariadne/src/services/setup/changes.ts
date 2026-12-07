import { isAbsolute } from "node:path";
import { Exit, errorMessage } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { throughLink } from "../paths";
import { runGit, SUCCESS, splitNul } from "../repo";
import { readConfig } from "../store";
import { needsTrust, trustStatus } from "../trust/status";
import { escapedText } from "./escape";
import { DIRECTORY_ENTRY, type Fingerprint, hooksLabel, takeFingerprint } from "./fingerprint";
import { type GitDirectories, gitDirectories } from "./git-directories";
import { type PermissionRules, permissionNotes, readPermissionRules } from "./permissions";
import { skillNotes } from "./skill-notes";

export type Observation = { fingerprint: Fingerprint; git: GitDirectories; rules: PermissionRules };
export type SetupChange = { text: string; watch: string };
export type Uncompared = { where: string; count: number };
export type SetupChanges = {
  changes: SetupChange[];
  notes: string[];
  problems: string[];
  uncompared: Uncompared[];
  complete: boolean;
};

type Kind = "added" | "changed" | "removed";
type Difference = { kind: Kind; path: string };
type Attempt<T> = { value: T; failure: string | null };

const NOT_IGNORED = 1;
const GIT_DIRECTORY_PREFIX = ".git/";
const PARENT_PREFIX = "../";
const IGNORED_MARK = " (git-ignored)";
const TRUST_COMMAND = "ari trust";

export async function observe(root: string, known?: GitDirectories): Promise<Observation> {
  const git = known ?? (await gitDirectories(root));
  return { fingerprint: takeFingerprint(root, git), git, rules: readPermissionRules(root) };
}

export async function describeChanges(root: string, before: Observation): Promise<SetupChanges> {
  try {
    return await compare(root, before, await observe(root, before.git));
  } catch (error) {
    const reason = escapedText(errorMessage(error));
    return {
      changes: [],
      complete: false,
      notes: [],
      problems: [`ari could not list what changed: ${reason}`],
      uncompared: [],
    };
  }
}

async function compare(root: string, before: Observation, after: Observation): Promise<SetupChanges> {
  const skipped = new Map([...before.fingerprint.skipped, ...after.fingerprint.skipped]);
  for (const label of before.fingerprint.unreadable) {
    if (after.fingerprint.unreadable.has(label)) skipped.set(label, label);
  }
  const differences = differencesBetween(before.fingerprint, after.fingerprint, skipped);
  const present = differences.filter(({ kind }) => kind !== "removed").map(({ path }) => path);
  const marks = await attempt("tell which files git ignores", () => ignoredPaths(root, present), new Set<string>());
  const hooks = await attempt("tell where git runs its hooks from", () => gitDirectories(root), null);
  const movedLabel =
    hooks.value !== null && hooks.value.hooksDirectory !== before.git.hooksDirectory
      ? hooksLabel(root, hooks.value.hooksDirectory)
      : null;
  if (movedLabel !== null) skipped.set(movedLabel, movedLabel);
  const trust = await attempt("check the trust of .ari/", () => configProblems(root), []);
  const links = [...after.fingerprint.outside].sort(([left], [right]) => compareStrings(left, right));
  const watches = after.fingerprint.watches;
  return {
    changes: differences.map(({ kind, path }) => ({
      text: `${kind} ${escapedText(path)}${marks.value.has(path) ? IGNORED_MARK : ""}`,
      watch: watchOf(watches, path),
    })),
    complete: hooks.failure === null && trust.failure === null,
    notes: [
      ...present.flatMap((path) => skillNotes(root, path)),
      ...permissionNotes(before.rules, after.rules),
      ...links.map(
        ([path, target]) =>
          `${escapedText(path)} is a symbolic link to ${escapedText(target)}, which leaves the repository; ari did not look through it`,
      ),
      ...(movedLabel === null
        ? []
        : [`git now runs its hooks from ${escapedText(movedLabel)}, which ari did not compare`]),
    ],
    problems: [
      ...trust.value,
      ...[hooks.failure, trust.failure, marks.failure].filter((failure): failure is string => failure !== null),
    ],
    uncompared: groupsOf(skipped),
  };
}

async function attempt<T>(what: string, run: () => Promise<T> | T, fallback: T): Promise<Attempt<T>> {
  try {
    return { failure: null, value: await run() };
  } catch (error) {
    return { failure: `ari could not ${what}: ${escapedText(errorMessage(error))}`, value: fallback };
  }
}

function differencesBetween(
  before: Fingerprint,
  after: Fingerprint,
  skipped: ReadonlyMap<string, string>,
): Difference[] {
  const watches = after.watches;
  const paths = [...new Set([...before.entries.keys(), ...after.entries.keys()])]
    .filter((path) => !isHidden(before, after, skipped, path))
    .sort(compareStrings);
  const differences = paths.flatMap((path): Difference[] => {
    const was = before.entries.get(path);
    const now = after.entries.get(path);
    if ((was ?? DIRECTORY_ENTRY) === (now ?? DIRECTORY_ENTRY)) return [];
    if (was === undefined) return [{ kind: "added", path }];
    return [{ kind: now === undefined ? "removed" : "changed", path }];
  });
  return differences.sort((left, right) => rankOf(watches, left.path) - rankOf(watches, right.path));
}

function isHidden(
  before: Fingerprint,
  after: Fingerprint,
  skipped: ReadonlyMap<string, string>,
  path: string,
): boolean {
  const unrecorded = (fingerprint: Fingerprint): boolean =>
    fingerprint.skipped.has(path) && !fingerprint.entries.has(path);
  return unrecorded(before) || unrecorded(after) || hasSkippedAncestor(skipped, path);
}

function rankOf(watches: readonly string[], path: string): number {
  const rank = watches.findIndex(
    (watch) => path === watch || path.startsWith(`${watch}/`) || watch.startsWith(`${path}/`),
  );
  return rank === -1 ? watches.length : rank;
}

function watchOf(watches: readonly string[], path: string): string {
  return watches[rankOf(watches, path)] ?? path;
}

function hasSkippedAncestor(skipped: ReadonlyMap<string, string>, path: string): boolean {
  if (skipped.size === 0) return false;
  const parts = path.split("/");
  return parts.slice(0, -1).some((_, index) => skipped.has(parts.slice(0, index + 1).join("/")));
}

function groupsOf(skipped: ReadonlyMap<string, string>): Uncompared[] {
  const counts = new Map<string, number>();
  for (const where of skipped.values()) counts.set(where, (counts.get(where) ?? 0) + 1);
  return [...counts]
    .map(([where, count]) => ({ count, where }))
    .sort((left, right) => right.count - left.count || compareStrings(left.where, right.where));
}

async function ignoredPaths(root: string, paths: readonly string[]): Promise<ReadonlySet<string>> {
  const checked = paths.filter((path) => isCheckable(root, path));
  if (checked.length === 0) return new Set();
  const stdin = checked.map((path) => `${path}\0`).join("");
  const result = await runGit(root, ["check-ignore", "--no-index", "-z", "--stdin"], {
    allowedExitCodes: [SUCCESS, NOT_IGNORED],
    stdin,
  });
  return new Set(splitNul(result.stdout));
}

function isCheckable(root: string, path: string): boolean {
  const outside = isAbsolute(path) || path === ".." || path.startsWith(PARENT_PREFIX);
  return !(outside || path.startsWith(GIT_DIRECTORY_PREFIX) || throughLink(root, path));
}

function configProblems(root: string): string[] {
  try {
    const config = readConfig(root);
    const status = trustStatus(root, config);
    return needsTrust(status)
      ? [`The commands in .ari/ are not trusted yet: run '${TRUST_COMMAND}' to read them and decide`]
      : [];
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return [`.ari/config.json is not usable: ${escapedText(error.message)}`];
  }
}

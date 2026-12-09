import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { runGit, treeHash } from "../repo";
import { RECORD_GLOB } from "../store";

export type ArgusLocation = { configPath: string; stateDirectory: string };
export type LocatedArgus = { location: ArgusLocation; problem: null } | { location: null; problem: string };

export const ARI_WRITES: readonly string[] = [RECORD_GLOB, ".ari/knowledge/**"];

const STATE_DIRECTORIES = ["cache", "reports", "reviews", "verifications"];
const PROBE_NAME = "ari-probe";
const IGNORED = 0;
const NOT_IGNORED = 1;

export function locateArgusConfig(root: string, configured: string): LocatedArgus {
  const configPath = resolve(root, configured);
  if (!existsSync(configPath)) return { location: null, problem: `the argus config ${configured} does not exist` };
  try {
    return { location: { configPath, stateDirectory: realpathSync(dirname(configPath)) }, problem: null };
  } catch {
    return { location: null, problem: `the directory of the argus config ${configured} cannot be read` };
  }
}

export async function requireQuietState(root: string, location: ArgusLocation): Promise<void> {
  const realRoot = realpathSync(root);
  for (const directory of STATE_DIRECTORIES) {
    const state = join(location.stateDirectory, directory);
    if (!isInside(realRoot, state)) continue;
    const inside = relative(realRoot, state).split(sep).join("/");
    if (await isIgnored(root, `${inside}/${PROBE_NAME}`)) continue;
    throw new Exit(
      `Cannot run argus: its state directory ${inside} is inside the repository and git does not ignore it, so running argus would change the working tree that the review hashes`,
      `Keep the argus config outside the repository, for example 'argus init --root . --config <directory outside the repository>/config.json', or add ${inside}/ to .gitignore. Pass --no-argus to review without it`,
      FAILURE_EXIT_CODE,
      { tag: "ArgusStateInRepository" },
    );
  }
}

export function watchedTree(root: string): Promise<string> {
  return treeHash(root, ARI_WRITES);
}

export async function requireUnchangedTree(root: string, before: string, doing = "collected evidence"): Promise<void> {
  if ((await watchedTree(root)) === before) return;
  throw new Exit(
    `The working tree changed while argus ${doing}, so the review stops`,
    "Keep the state of the argus config outside the repository or ignored by git, make sure that the argus command only reads the project, and leave the files alone while the review runs",
    FAILURE_EXIT_CODE,
    { tag: "ArgusChangedTree" },
  );
}

function isInside(root: string, path: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

async function isIgnored(root: string, path: string): Promise<boolean> {
  try {
    const result = await runGit(root, ["check-ignore", "--quiet", "--", path], {
      allowedExitCodes: [IGNORED, NOT_IGNORED],
    });
    return result.exitCode === IGNORED;
  } catch {
    return false;
  }
}

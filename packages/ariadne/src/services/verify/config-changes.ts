import { compareStrings } from "../../domain/compare";
import { ALLOWED_SIGNERS_PATH, isAriConfigPath } from "../ari-paths";
import { signerChanges, signersAt } from "../decisions/allowed-signers";
import { runGit, splitNul } from "../repo";
import { ARI_DIRECTORY } from "../store";
import { commitPaths, mergesOf, rangeRevisions, remergePaths, remergeSupport } from "./commit-paths";
import { hasRange, type RangedWindow, type VerifyWindow } from "./context";

export type ConfigChange = { path: string; details: string[] };

const MERGE_PARENTS = 2;

export async function configChanges(root: string, window: VerifyWindow): Promise<ConfigChange[]> {
  if (!hasRange(window)) return [];
  const paths = (await changedPaths(root, window)).filter(isAriConfigPath);
  const changes: ConfigChange[] = [];
  for (const path of [...new Set(paths)].sort(compareStrings)) {
    changes.push({ details: path === ALLOWED_SIGNERS_PATH ? await signerDetails(root, window) : [], path });
  }
  return changes;
}

async function signerDetails(root: string, { fork, head }: RangedWindow): Promise<string[]> {
  return signerChanges(await signersAt(root, fork), await signersAt(root, head));
}

async function changedPaths(root: string, window: RangedWindow): Promise<string[]> {
  if (window.mode !== "local") {
    const args = ["diff", "--name-only", "--no-renames", "-z", window.fork, window.head, "--", ARI_DIRECTORY];
    return splitNul((await runGit(root, args)).stdout);
  }
  const revisions = rangeRevisions(window);
  const committed = (await commitPaths(root, revisions, "combined")).map(({ path }) => path);
  const merges = (await mergesOf(root, revisions)).filter(({ parents }) => parents.length === MERGE_PARENTS);
  if (merges.length === 0 || !(await remergeSupport(root)).supported) return committed;
  const resolved: string[] = [];
  for (const { commit } of merges) resolved.push(...(await remergePaths(root, commit)));
  return [...committed, ...resolved];
}

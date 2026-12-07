import { resolve } from "node:path";
import { runGit } from "../repo";

export type GitDirectories = { gitDirectory: string; commonDirectory: string; hooksDirectory: string };

const LISTED_LINES = 3;

export async function gitDirectories(root: string): Promise<GitDirectories> {
  const listed = await runGit(root, ["rev-parse", "--git-dir", "--git-common-dir", "--git-path", "hooks"]);
  const lines = listed.stdout.trim().split("\n");
  if (lines.length !== LISTED_LINES)
    throw new Error(`git rev-parse listed ${lines.length} lines in ${root}, not ${LISTED_LINES}`);
  const [gitDirectory = "", commonDirectory = "", hooksDirectory = ""] = lines.map((line) => resolve(root, line));
  return { commonDirectory, gitDirectory, hooksDirectory };
}

export async function isLinkedWorktree(root: string): Promise<boolean> {
  const { commonDirectory, gitDirectory } = await gitDirectories(root);
  return commonDirectory !== gitDirectory;
}

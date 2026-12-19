import { runGit } from "./repo";
import { recordFile } from "./store";

export type TaskCommits = { started: string; finished: string };

const SUCCESS = 0;
const NO = 1;
const FATAL = 128;

export async function statusAt(root: string, commit: string, id: string): Promise<unknown> {
  const record = parsed(await fileAt(root, commit, recordFile(id)));
  return isObject(record) ? (record.status ?? null) : null;
}

export async function fileAt(root: string, commit: string, path: string): Promise<string | null> {
  const shown = await runGit(root, ["show", `${commit}:${path}`], { allowedExitCodes: [SUCCESS, FATAL] });
  return shown.exitCode === SUCCESS ? shown.stdout : null;
}

export async function hasCommit(root: string, commit: string): Promise<boolean> {
  return (await commitOf(root, commit)) !== null;
}

export async function parentOf(root: string, commit: string): Promise<string | null> {
  return commitOf(root, `${commit}^`);
}

export async function isAncestor(root: string, ancestor: string, commit: string): Promise<boolean> {
  const args = ["merge-base", "--is-ancestor", ancestor, commit];
  return (await runGit(root, args, { allowedExitCodes: [SUCCESS, NO] })).exitCode === SUCCESS;
}

export async function commonAncestor(root: string, left: string, right: string): Promise<string | null> {
  const result = await runGit(root, ["merge-base", left, right], { allowedExitCodes: [SUCCESS, NO] });
  return result.exitCode === SUCCESS ? result.stdout.trim() : null;
}

export async function commitsBetween(root: string, from: string, to: string): Promise<number> {
  return Number((await runGit(root, ["rev-list", "--count", `${from}..${to}`])).stdout.trim());
}

export async function isShallow(root: string): Promise<boolean> {
  return (await runGit(root, ["rev-parse", "--is-shallow-repository"])).stdout.trim() === "true";
}

async function commitOf(root: string, revision: string): Promise<string | null> {
  const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`];
  const result = await runGit(root, args, { allowedExitCodes: [SUCCESS, NO] });
  return result.exitCode === SUCCESS ? result.stdout.trim() : null;
}

function parsed(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

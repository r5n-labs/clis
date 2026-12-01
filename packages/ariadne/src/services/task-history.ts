import type { StageEvidence, TaskRecord } from "../domain/types";
import { runGit } from "./repo";
import { recordFile } from "./store";

export type TaskCommits = { started: string; finished: string };

type StoredRecord = { base: unknown; created: unknown; evidence: Record<string, unknown> | null; status: unknown };

const SUCCESS = 0;
const NO = 1;
const FATAL = 128;
const LINE_BREAK = "\n";

export async function taskCommits(root: string, record: TaskRecord): Promise<TaskCommits | null> {
  const evidence = record.evidence.at(-1);
  if (record.status !== "done" || evidence === undefined) return null;
  const file = recordFile(record.id);
  const log = await runGit(root, ["log", "--reverse", "--format=%H", "HEAD", "--", file]);
  let started: string | null = null;
  for (const commit of log.stdout.split(LINE_BREAK).filter((line) => line.length > 0)) {
    const stored = storedRecord(await fileAt(root, commit, file));
    if (stored === null || stored.created !== record.history[0]?.at) continue;
    if (stored.base !== null) started ??= commit;
    if (carriesEvidence(stored, evidence)) return { finished: commit, started: started ?? commit };
  }
  return null;
}

export async function statusAt(root: string, commit: string, id: string): Promise<unknown> {
  return storedRecord(await fileAt(root, commit, recordFile(id)))?.status ?? null;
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

function storedRecord(text: string | null): StoredRecord | null {
  const record = parsed(text);
  if (!isObject(record)) return null;
  const evidence = Array.isArray(record.evidence) ? record.evidence.at(-1) : null;
  const created = Array.isArray(record.history) ? record.history[0] : null;
  return {
    base: record.base ?? null,
    created: isObject(created) ? created.at : null,
    evidence: isObject(evidence) ? evidence : null,
    status: record.status,
  };
}

function carriesEvidence(stored: StoredRecord, { at, stage, treeHash }: StageEvidence): boolean {
  const last = stored.evidence;
  return last !== null && last.at === at && last.stage === stage && last.treeHash === treeHash;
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

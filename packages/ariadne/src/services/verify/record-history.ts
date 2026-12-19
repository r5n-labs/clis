import { Exit } from "@r5n/cli-core";
import { parseContract } from "../../domain/contract";
import type { AriConfig, Contract, TaskRecord } from "../../domain/types";
import { parseRecord } from "../record-schema";
import { runGit } from "../repo";
import { contractFile, recordFile } from "../store";
import { fileAt } from "../task-history";

export type RecordVersion = { commit: string; record: TaskRecord };

const SHORT_COMMIT_LENGTH = 12;
const LINE_BREAK = "\n";

export function shortCommit(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

export function incarnationOf(record: TaskRecord): string | null {
  return record.history[0]?.at ?? null;
}

export function sameIncarnation(left: TaskRecord, right: TaskRecord): boolean {
  return incarnationOf(left) === incarnationOf(right);
}

export async function recordAt(root: string, commit: string, id: string): Promise<TaskRecord | null> {
  return storedRecord(id, await fileAt(root, commit, recordFile(id)));
}

export async function contractAt(
  root: string,
  commit: string,
  id: string,
  config: AriConfig,
): Promise<{ text: string; contract: Contract | null } | null> {
  const text = await fileAt(root, commit, contractFile(id));
  if (text === null) return null;
  try {
    return { contract: parseContract(id, text, config), text };
  } catch (error) {
    if (error instanceof Exit) return { contract: null, text };
    throw error;
  }
}

export async function recordVersions(root: string, id: string, head: string): Promise<RecordVersion[]> {
  const args = ["log", "--full-history", "--topo-order", "--reverse", "--format=%H", head, "--", recordFile(id)];
  const log = await runGit(root, args);
  const versions: RecordVersion[] = [];
  for (const commit of log.stdout.split(LINE_BREAK).filter((line) => line.length > 0)) {
    const record = await recordAt(root, commit, id);
    if (record !== null) versions.push({ commit, record });
  }
  return versions;
}

function storedRecord(id: string, text: string | null): TaskRecord | null {
  if (text === null) return null;
  try {
    return parseRecord(id, JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof Exit) return null;
    throw error;
  }
}

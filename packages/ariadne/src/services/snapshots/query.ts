import { requireTaskId, stateDirectory } from "../store";
import { integrityProblems } from "./integrity";
import { readSnapshot, readSnapshots } from "./store";
import type { SnapshotEntry, UnreadableSnapshot } from "./types";

export type SnapshotRow = {
  id: string;
  at: string;
  task: string;
  kind: SnapshotEntry["kind"];
  trigger: string | null;
  reason: string | null;
  stage: string | null;
  status: string | null;
  artifacts: string[];
  estimatedTokens: number | null;
  restores: string | null;
  pruned: string[];
};
export type SnapshotListing = { entries: SnapshotRow[]; unreadable: UnreadableSnapshot[] };
export type SnapshotView = { entry: SnapshotEntry; integrity: { ok: boolean; problems: string[] } };

export async function listSnapshots(root: string, options: { task?: string } = {}): Promise<SnapshotListing> {
  const task = options.task === undefined ? undefined : requireTaskId(options.task);
  const history = readSnapshots(await stateDirectory(root));
  return {
    entries: history.entries.filter((entry) => task === undefined || entry.task === task).map(rowOf),
    unreadable: history.unreadable,
  };
}

export async function showSnapshot(root: string, id: string): Promise<SnapshotView> {
  const entry = readSnapshot(await stateDirectory(root), id);
  const problems = integrityProblems(entry);
  return { entry, integrity: { ok: problems.length === 0, problems } };
}

function rowOf(entry: SnapshotEntry): SnapshotRow {
  const { at, id, kind, pruned, task } = entry;
  if (entry.kind === "restore") {
    return {
      artifacts: entry.written.map((file) => file.path),
      at,
      estimatedTokens: null,
      id,
      kind,
      pruned,
      reason: null,
      restores: entry.restores,
      stage: null,
      status: null,
      task,
      trigger: null,
    };
  }
  return {
    artifacts: entry.artifacts.map((artifact) => artifact.path),
    at,
    estimatedTokens: entry.context.estimatedTokens,
    id,
    kind,
    pruned,
    reason: entry.reason,
    restores: null,
    stage: entry.record.stageName,
    status: entry.record.status,
    task,
    trigger: entry.trigger,
  };
}

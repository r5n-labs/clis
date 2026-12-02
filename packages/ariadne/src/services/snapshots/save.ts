import { Exit } from "@r5n/cli-core";
import { readActive, readConfig, stateDirectory } from "../store";
import type { Clock } from "../workflow";
import { capturePlan, planKey } from "./capture";
import { readSnapshots, removeSnapshots, withSnapshotLock, writeSnapshotEntry } from "./store";
import type { AutomaticTrigger, SaveEntry, SnapshotEntry, SnapshotPlan, SnapshotTrigger } from "./types";

export type SaveOptions = { task?: string; reason?: string; trigger?: SnapshotTrigger; clock?: Clock };
export type SaveResult = {
  saved: boolean;
  id: string;
  task: string;
  pack: string;
  stage: string | null;
  status: string;
  artifacts: string[];
  context: { sha256: string; estimatedTokens: number; knowledge: string[] };
  pruned: string[];
  warnings: string[];
};
export type AutomaticSnapshot = { id: string | null; warning: string | null };

const systemClock: Clock = () => new Date().toISOString();
const NOTHING: AutomaticSnapshot = { id: null, warning: null };

export async function saveSnapshot(root: string, options: SaveOptions = {}): Promise<SaveResult> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const task = options.task ?? activeTaskId(state);
  const { plan, warnings } = await capturePlan(root, task, config);
  const at = (options.clock ?? systemClock)();
  return withSnapshotLock(state, () => {
    const own = readSnapshots(state).entries.filter((entry) => entry.task === task);
    const latest = own.findLast(isSave);
    if (latest !== undefined && planKey(latest) === planKey(plan)) {
      return describe(latest.id, task, plan, [], warnings, false);
    }
    const pruned = own.slice(0, Math.max(0, own.length + 1 - config.snapshots.keep)).map((entry) => entry.id);
    const entry = writeSnapshotEntry(state, at, {
      ...plan,
      kind: "save",
      pruned,
      reason: options.reason ?? null,
      task,
      trigger: options.trigger ?? "manual",
    });
    removeSnapshots(state, pruned);
    return describe(entry.id, task, plan, pruned, warnings, true);
  });
}

export async function snapshotAutomatically(
  root: string,
  task: string,
  trigger: AutomaticTrigger,
  options: { clock?: Clock } = {},
): Promise<AutomaticSnapshot> {
  try {
    if (!readConfig(root).snapshots.auto) return NOTHING;
    const saved = await saveSnapshot(root, { clock: options.clock, task, trigger });
    return {
      id: saved.saved ? saved.id : null,
      warning: saved.warnings.length === 0 ? null : saved.warnings.join("; "),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { id: null, warning: `ari could not save a snapshot of task "${task}" (${reason})` };
  }
}

export function isSave(entry: SnapshotEntry): entry is SaveEntry {
  return entry.kind === "save";
}

function activeTaskId(state: string): string {
  const pointer = readActive(state);
  if (pointer !== null) return pointer.task;
  throw new Exit("No task is active in this worktree", "Pass --task <id>, or run 'ari next' to see what to do");
}

function describe(
  id: string,
  task: string,
  plan: SnapshotPlan,
  pruned: string[],
  warnings: string[],
  saved: boolean,
): SaveResult {
  const { artifacts, context, record } = plan;
  return {
    artifacts: artifacts.map((artifact) => artifact.path),
    context: { estimatedTokens: context.estimatedTokens, knowledge: context.knowledge, sha256: context.sha256 },
    id,
    pack: record.pack,
    pruned,
    saved,
    stage: record.stageName,
    status: record.status,
    task,
    warnings,
  };
}

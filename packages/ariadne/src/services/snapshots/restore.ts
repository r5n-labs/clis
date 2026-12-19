import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { acceptCommand } from "../../domain/commands";
import { hashContract } from "../../domain/contract";
import { resolvePack } from "../../domain/packs";
import { type Clock, systemClock } from "../clock";
import { entryAt, throughLink } from "../paths";
import { snapshotBytes, snapshotOf } from "../sleep-ledger";
import { listProjectPacks, readConfig, readTask, stateDirectory, writeAtomically } from "../store";
import { artifactPaths, isRestorablePath } from "./artifacts";
import { integrityProblems } from "./integrity";
import { isSave } from "./save";
import { readSnapshot, readSnapshots, removeSnapshots, withSnapshotLock, writeSnapshotEntry } from "./store";
import type { RestoredFile, SaveEntry, SnapshotArtifact } from "./types";

export type RestoreOptions = { dryRun?: boolean; clock?: Clock };
export type RestoredRow = { path: string; before: string | null; sha256: string };
export type RestoreReport = {
  snapshot: string;
  task: string;
  dryRun: boolean;
  written: RestoredRow[];
  unchanged: string[];
  notRestored: { path: string; reason: string }[];
  ledger: string | null;
  notice: string | null;
  context: { sha256: string; estimatedTokens: number; knowledge: string[]; text: string };
};

type Plan = { write: { artifact: SnapshotArtifact; before: RestoredFile["before"] }[]; unchanged: string[] };

const NOTHING_CHANGED = "Nothing was changed.";
const OUTSIDE_DESIGNS = "it lies outside .ari/designs/, and a restore writes only designs";

export async function restoreSnapshot(root: string, id: string, options: RestoreOptions = {}): Promise<RestoreReport> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const entry = readSnapshot(state, id);
  if (!isSave(entry)) {
    throw new Exit(
      `Snapshot entry ${id} records a restore, not a saved plan`,
      "Restore an entry that 'ari memory --snapshots' shows as a save",
    );
  }
  const problems = integrityProblems(entry);
  if (problems.length > 0) {
    throw new Exit(
      `Snapshot ${id} is not intact: ${problems.join("; ")}`,
      `${NOTHING_CHANGED} Restore another snapshot, or delete the entry file`,
    );
  }
  const { contractText, task } = readTask(root, entry.task, config);
  requireRestorable(entry, task.record.status, hashContract(contractText));
  const pack = resolvePack(task.contract.pack, listProjectPacks(root));
  const allowed = new Set(artifactPaths(pack, entry.task));
  const stray = entry.artifacts.filter(({ path }) => !allowed.has(path)).map(({ path }) => path);
  if (stray.length > 0) {
    throw new Exit(
      `Snapshot ${id} names ${stray.join(", ")}, which ${stray.length === 1 ? "is" : "are"} not an artifact path of pack "${pack.name}"`,
      `${NOTHING_CHANGED} The entry was edited or the pack changed; delete the entry file`,
    );
  }
  const designs = entry.artifacts.filter(({ path }) => isRestorablePath(path));
  const notRestored = entry.artifacts
    .filter(({ path }) => !isRestorablePath(path))
    .map(({ path }) => ({ path, reason: OUTSIDE_DESIGNS }));
  const dryRun = options.dryRun === true;
  const planned = planWrites(root, designs);
  const report = reportOf(entry, notRestored, planned, dryRun);
  if (dryRun || planned.write.length === 0) return report;
  const at = (options.clock ?? systemClock)();
  return withSnapshotLock(state, () => {
    const plan = planWrites(root, designs);
    const current = reportOf(entry, notRestored, plan, dryRun);
    if (plan.write.length === 0) return current;
    for (const { artifact } of plan.write) {
      writeAtomically(join(root, artifact.path), snapshotBytes(artifact.file));
    }
    const own = readSnapshots(state).entries.filter((candidate) => candidate.task === entry.task);
    const candidates = own.filter((candidate) => candidate.id !== id);
    const pruned = candidates.slice(0, Math.max(0, own.length + 1 - config.snapshots.keep)).map((item) => item.id);
    const logged = writeSnapshotEntry(state, at, {
      kind: "restore",
      pruned,
      restores: id,
      task: entry.task,
      written: plan.write.map(({ artifact, before }) => ({
        before,
        path: artifact.path,
        sha256: artifact.file.sha256,
      })),
    });
    removeSnapshots(state, pruned);
    return { ...current, ledger: logged.id };
  });
}

function reportOf(
  entry: SaveEntry,
  notRestored: RestoreReport["notRestored"],
  plan: Plan,
  dryRun: boolean,
): RestoreReport {
  const { estimatedTokens, knowledge, sha256, text } = entry.context;
  return {
    context: { estimatedTokens, knowledge, sha256, text },
    dryRun,
    ledger: null,
    notRestored,
    notice: plan.write.length === 0 ? null : approvalNotice(entry.task),
    snapshot: entry.id,
    task: entry.task,
    unchanged: plan.unchanged,
    written: plan.write.map(({ artifact, before }) => ({
      before: before?.sha256 ?? null,
      path: artifact.path,
      sha256: artifact.file.sha256,
    })),
  };
}

function requireRestorable(entry: SaveEntry, status: string, contractHash: string): void {
  if (status === "done") {
    throw new Exit(
      `Task "${entry.task}" is done, so its plan is final and snapshot ${entry.id} cannot be restored`,
      `${NOTHING_CHANGED} 'ari memory --snapshots ${entry.id}' prints what the snapshot held`,
    );
  }
  if (contractHash === entry.contract.sha256) return;
  throw new Exit(
    `The contract of "${entry.task}" changed since snapshot ${entry.id} was taken, so the designs of that plan may no longer fit it`,
    `${NOTHING_CHANGED} If the change was intended, ask a person to accept it ('${acceptCommand(entry.task)}') and take a new snapshot, or put the contract back from 'ari memory --snapshots ${entry.id}' first`,
  );
}

function planWrites(root: string, designs: readonly SnapshotArtifact[]): Plan {
  const problems: string[] = [];
  const plan: Plan = { unchanged: [], write: [] };
  for (const artifact of designs) {
    const target = join(root, artifact.path);
    const stats = entryAt(target);
    if (stats?.isSymbolicLink() === true || throughLink(root, artifact.path)) {
      problems.push(`${artifact.path} is a symbolic link or lies behind one`);
      continue;
    }
    if (stats !== null && !stats.isFile()) {
      problems.push(`${artifact.path} is not a regular file`);
      continue;
    }
    const before = stats === null ? null : snapshotOf(readFileSync(target));
    if (before?.sha256 === artifact.file.sha256) plan.unchanged.push(artifact.path);
    else plan.write.push({ artifact, before });
  }
  if (problems.length === 0) return plan;
  throw new Exit(
    `A restore would write through a path that is not an ordinary file: ${problems.join("; ")}`,
    `${NOTHING_CHANGED} Replace it with a regular file or remove it, then restore again`,
  );
}

function approvalNotice(task: string): string {
  return `An approval covers the exact bytes it was given for, so an approval of the previous bytes no longer applies to the restored files; a human runs 'ari approve ${task}' again after reviewing them`;
}

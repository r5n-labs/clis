import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { acceptCommand } from "../../domain/commands";
import { hashContract } from "../../domain/contract";
import { resolvePack } from "../../domain/packs";
import type { AriConfig } from "../../domain/types";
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
type Applied = { written: RestoredFile[]; unchanged: string[]; stoppedBy: string | null };
type Restorable = { entry: SaveEntry; designs: SnapshotArtifact[]; notRestored: RestoreReport["notRestored"] };
type Inspection = { before: RestoredFile["before"] } | { problem: string };
type RestoreRequest = { root: string; state: string; config: AriConfig; id: string; dryRun: boolean; clock: Clock };

const NOTHING_CHANGED = "Nothing was changed.";
const OUTSIDE_DESIGNS = "it lies outside .ari/designs/, and a restore writes only designs";

export async function restoreSnapshot(root: string, id: string, options: RestoreOptions = {}): Promise<RestoreReport> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const dryRun = options.dryRun === true;
  const request: RestoreRequest = { clock: options.clock ?? systemClock, config, dryRun, id, root, state };
  return dryRun ? restoreFrom(request) : withSnapshotLock(state, () => restoreFrom(request));
}

function restoreFrom(request: RestoreRequest): RestoreReport {
  const { clock, config, dryRun, root, state } = request;
  const { designs, entry, notRestored } = loadRestorable(request);
  const plan = planWrites(root, designs);
  const reportOf = ({ unchanged, written }: Pick<Applied, "unchanged" | "written">, ledger: string | null) =>
    reportFor(entry, { dryRun, ledger, notRestored, unchanged, written });
  if (dryRun || plan.write.length === 0) return reportOf({ unchanged: plan.unchanged, written: pending(plan) }, null);
  const at = clock();
  const applied = applyPlan(root, plan);
  const ledger = applied.written.length === 0 ? null : logRestore(state, config, entry, applied.written, at);
  if (applied.stoppedBy !== null) throw stoppedMidway(applied.stoppedBy, applied.written, ledger);
  return reportOf(applied, ledger);
}

function loadRestorable({ config, id, root, state }: RestoreRequest): Restorable {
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
  return {
    designs: entry.artifacts.filter(({ path }) => isRestorablePath(path)),
    entry,
    notRestored: entry.artifacts
      .filter(({ path }) => !isRestorablePath(path))
      .map(({ path }) => ({ path, reason: OUTSIDE_DESIGNS })),
  };
}

function pending(plan: Plan): RestoredFile[] {
  return plan.write.map(({ artifact, before }) => ({ before, path: artifact.path, sha256: artifact.file.sha256 }));
}

function reportFor(
  entry: SaveEntry,
  outcome: {
    dryRun: boolean;
    ledger: string | null;
    notRestored: RestoreReport["notRestored"];
    unchanged: string[];
    written: RestoredFile[];
  },
): RestoreReport {
  const { estimatedTokens, knowledge, sha256, text } = entry.context;
  return {
    context: { estimatedTokens, knowledge, sha256, text },
    dryRun: outcome.dryRun,
    ledger: outcome.ledger,
    notRestored: outcome.notRestored,
    notice: outcome.written.length === 0 ? null : approvalNotice(entry.task),
    snapshot: entry.id,
    task: entry.task,
    unchanged: outcome.unchanged,
    written: outcome.written.map(({ before, path, sha256: written }) => ({
      before: before?.sha256 ?? null,
      path,
      sha256: written,
    })),
  };
}

function applyPlan(root: string, plan: Plan): Applied {
  const applied: Applied = { stoppedBy: null, unchanged: [...plan.unchanged], written: [] };
  for (const { artifact } of plan.write) {
    const inspected = inspect(root, artifact.path);
    if ("problem" in inspected) return { ...applied, stoppedBy: inspected.problem };
    const { before } = inspected;
    if (before?.sha256 === artifact.file.sha256) {
      applied.unchanged.push(artifact.path);
      continue;
    }
    writeAtomically(join(root, artifact.path), snapshotBytes(artifact.file));
    applied.written.push({ before, path: artifact.path, sha256: artifact.file.sha256 });
  }
  return applied;
}

function logRestore(state: string, config: AriConfig, entry: SaveEntry, written: RestoredFile[], at: string): string {
  const own = readSnapshots(state).entries.filter((candidate) => candidate.task === entry.task);
  const candidates = own.filter((candidate) => candidate.id !== entry.id);
  const pruned = candidates.slice(0, Math.max(0, own.length + 1 - config.snapshots.keep)).map((item) => item.id);
  const logged = writeSnapshotEntry(state, at, {
    kind: "restore",
    pruned,
    restores: entry.id,
    task: entry.task,
    written,
  });
  removeSnapshots(state, pruned);
  return logged.id;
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
    const inspected = inspect(root, artifact.path);
    if ("problem" in inspected) {
      problems.push(inspected.problem);
      continue;
    }
    const { before } = inspected;
    if (before?.sha256 === artifact.file.sha256) plan.unchanged.push(artifact.path);
    else plan.write.push({ artifact, before });
  }
  if (problems.length === 0) return plan;
  throw notOrdinary(problems);
}

function inspect(root: string, path: string): Inspection {
  const target = join(root, path);
  const stats = entryAt(target);
  if (stats?.isSymbolicLink() === true || throughLink(root, path)) {
    return { problem: `${path} is a symbolic link or lies behind one` };
  }
  if (stats !== null && !stats.isFile()) return { problem: `${path} is not a regular file` };
  return { before: stats === null ? null : snapshotOf(readFileSync(target)) };
}

function notOrdinary(problems: readonly string[]): Exit {
  return new Exit(
    `A restore would write through a path that is not an ordinary file: ${problems.join("; ")}`,
    `${NOTHING_CHANGED} Replace it with a regular file or remove it, then restore again`,
  );
}

function stoppedMidway(problem: string, written: readonly RestoredFile[], ledger: string | null): Exit {
  if (ledger === null) return notOrdinary([problem]);
  return new Exit(
    `A restore stopped part-way: after it had written ${written.map(({ path }) => path).join(", ")}, ${problem}`,
    `The bytes that it replaced are kept in snapshot entry ${ledger}, which 'ari memory --snapshots ${ledger}' prints. Replace the path with a regular file or remove it, then restore again`,
  );
}

function approvalNotice(task: string): string {
  return `An approval covers the exact bytes it was given for, so an approval of the previous bytes no longer applies to the restored files; a human runs 'ari approve ${task}' again after reviewing them`;
}

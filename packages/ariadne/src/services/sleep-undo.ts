import { rmSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { isLocalId } from "../domain/quote";
import { unmarkNotesPromoted } from "../domain/record";
import type { KnowledgeEntry } from "../domain/types";
import { type Clock, systemClock } from "./clock";
import { requireAnyEntry, requireChangeable, requireEntry, rewriteEntry } from "./knowledge";
import { isTimestampId } from "./ledger-files";
import { rewriteLocalEntry, withLocalLock } from "./local-knowledge";
import {
  changesKnowledge,
  digestOf,
  hashOfFile,
  isNoteSupersede,
  isWorkEntry,
  pruneLedger,
  readLedger,
  SLEEP_LEDGER_KEEP,
  snapshotBytes,
  undoneBy,
  withSleepLock,
  withWarnings,
  writeLedger,
} from "./sleep-ledger";
import type {
  LedgerArchived,
  LedgerCreated,
  LedgerEntry,
  LedgerFile,
  LedgerWorkEntry,
  PromotedNotes,
} from "./sleep-ledger-types";
import {
  ARI_DIRECTORY,
  knowledgePath,
  readConfig,
  readRecord,
  recordIds,
  stateDirectory,
  updateRecord,
  writeAtomically,
} from "./store";

export type UndoReport = {
  undoes: string;
  restored: LedgerFile[];
  removed: LedgerFile[];
  unpromoted: PromotedNotes[];
  journalsNotRestored: string[];
  ledger: string;
  warnings?: string[];
};
export type UndoPreview = Omit<UndoReport, "ledger" | "warnings"> & { dryRun: true };
export type UndoOptions = { clock?: Clock };

type UndoPlan = {
  target: LedgerWorkEntry;
  restore: LedgerArchived[];
  remove: LedgerCreated[];
  unpromote: PromotedNotes[];
};

const KNOWLEDGE_DIRECTORY = "knowledge";
const HISTORY_HINT = `Every 'ari memory --sleep' pass that changed something and every '--apply' writes an entry under <git-path>/ari/sleep/, which keeps the newest ${SLEEP_LEDGER_KEEP}; an 'ari note --supersedes' entry is undone only by the ledger id that the note printed`;

export async function undoSleep(root: string, id: string | undefined, options: UndoOptions = {}): Promise<UndoReport> {
  const state = await stateDirectory(root);
  const at = (options.clock ?? systemClock)();
  return withSleepLock(state, () => {
    const plan = planUndo(root, state, id);
    for (const item of plan.restore) writeAtomically(knowledgePath(root, item.id), snapshotBytes(item.original));
    for (const item of plan.remove) rmSync(knowledgePath(root, item.id), { force: true });
    for (const { notes, task } of plan.unpromote) {
      updateRecord(root, state, task, (fresh) => unmarkNotesPromoted(fresh, notes));
    }
    const view = viewOf(plan);
    const entry = writeLedger(state, at, {
      kind: "undo",
      removed: view.removed,
      restored: view.restored,
      undoes: plan.target.id,
      unpromoted: view.unpromoted,
    });
    return withWarnings<UndoReport>({ ...view, ledger: entry.id }, pruneLedger(state, entry.id));
  });
}

export async function previewUndo(root: string, id: string | undefined): Promise<UndoPreview> {
  const state = await stateDirectory(root);
  return { ...viewOf(planUndo(root, state, id)), dryRun: true };
}

export async function restoreKnowledge(root: string, local: string, id: string): Promise<KnowledgeEntry> {
  if (isLocalId(id)) {
    return withLocalLock(local, () => {
      const restored: KnowledgeEntry = {
        ...requireArchived(requireAnyEntry(root, local, id)),
        status: "active",
        supersededBy: null,
      };
      rewriteLocalEntry(local, restored);
      return restored;
    });
  }
  readConfig(root);
  const state = await stateDirectory(root);
  return withSleepLock(state, () => {
    const entry = requireArchived(requireEntry(root, id));
    requireChangeable(id);
    const path = knowledgePath(root, id);
    const current = digestOf(path);
    const ledger = readLedger(state);
    const undone = undoneBy(ledger);
    const original = ledger
      .filter(isWorkEntry)
      .filter((work) => !undone.has(work.id))
      .reverse()
      .flatMap((work) => work.archived)
      .find((item) => item.id === id && item.sha256 === current)?.original;
    if (original === undefined) rewriteEntry(root, { ...entry, status: "active", supersededBy: null });
    else writeAtomically(path, snapshotBytes(original));
    return requireEntry(root, id);
  });
}

function requireArchived(entry: KnowledgeEntry): KnowledgeEntry {
  if (entry.status !== "active") return entry;
  throw new Exit(`Knowledge entry "${entry.id}" is already active`, "Run 'ari memory --all' to see archived entries");
}

function planUndo(root: string, state: string, id: string | undefined): UndoPlan {
  const target = chooseTarget(readLedger(state), id);
  const problems: string[] = [];
  const restore = target.archived.filter((item) => {
    const current = hashOfFile(knowledgePath(root, item.id));
    if (current === item.sha256) return true;
    if (current !== item.original.sha256) {
      problems.push(`${knowledgeFile(item.id)} ${current === null ? "is missing" : "changed after sleep archived it"}`);
    }
    return false;
  });
  const remove = target.created.filter((item) => {
    const current = hashOfFile(knowledgePath(root, item.id));
    if (current === null) return false;
    if (current === item.sha256) return true;
    problems.push(`${knowledgeFile(item.id)} changed after sleep created it`);
    return false;
  });
  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join("\n");
    throw new Exit(
      `Cannot undo sleep entry ${target.id}; ${problems.length} file(s) are not as it left them:\n${list}`,
      "Nothing was changed. Restore those files from git, undo the later sleep entries first, or use 'ari memory <id> --unarchive' for a single entry",
    );
  }
  return { remove, restore, target, unpromote: reopenable(root, target.promoted) };
}

function chooseTarget(entries: readonly LedgerEntry[], id: string | undefined): LedgerWorkEntry {
  const undone = undoneBy(entries);
  if (id === undefined) {
    const latest = entries
      .filter(isWorkEntry)
      .findLast((entry) => !undone.has(entry.id) && changesKnowledge(entry) && !isNoteSupersede(entry));
    if (latest !== undefined) return latest;
    throw new Exit("The sleep ledger has no entry that changed knowledge and is not undone yet", HISTORY_HINT);
  }
  const found = isTimestampId(id) ? entries.find((entry) => entry.id === id) : undefined;
  if (found === undefined) {
    const known = entries.length === 0 ? "none yet" : entries.map((entry) => entry.id).join(", ");
    throw new Exit(`The sleep ledger has no entry "${id}"`, `Known entries: ${known}`);
  }
  if (!isWorkEntry(found)) {
    throw new Exit(
      `Ledger entry ${id} records an undo itself`,
      "Run 'ari memory --sleep' or 'ari memory <id> --unarchive' instead",
    );
  }
  const by = undone.get(id);
  if (by !== undefined) throw new Exit(`Sleep entry ${id} was already undone by ${by}`, HISTORY_HINT);
  if (!changesKnowledge(found)) {
    throw new Exit(
      `Sleep entry ${id} changed no knowledge entry, so there is nothing to undo`,
      "Journals that sleep pruned cannot be restored",
    );
  }
  return found;
}

function reopenable(root: string, promoted: readonly PromotedNotes[]): PromotedNotes[] {
  const known = new Set(recordIds(root));
  return promoted.flatMap(({ notes, task }) => {
    if (!known.has(task)) return [];
    const record = readRecord(root, task);
    const reopened = notes.filter((index) => record.notes[index]?.promoted === true);
    return reopened.length === 0 ? [] : [{ notes: reopened, task }];
  });
}

function viewOf(plan: UndoPlan): Omit<UndoReport, "ledger" | "warnings"> {
  return {
    journalsNotRestored: plan.target.pruned.map((journal) => journal.task),
    removed: plan.remove.map(({ id, sha256 }) => ({ id, sha256 })),
    restored: plan.restore.map(({ id, original }) => ({ id, sha256: original.sha256 })),
    undoes: plan.target.id,
    unpromoted: plan.unpromote,
  };
}

function knowledgeFile(id: string): string {
  return `${ARI_DIRECTORY}/${KNOWLEDGE_DIRECTORY}/${id}.md`;
}

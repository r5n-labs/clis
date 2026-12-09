import { existsSync, realpathSync, rmSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { type Clock, systemClock } from "../clock";
import { isTimestampId } from "../ledger-files";
import { localPath, withImportLock, withLocalLock } from "../local-knowledge";
import { hashOfFile, withSleepLock } from "../sleep-ledger";
import { ARI_DIRECTORY, knowledgePath, stateDirectory, withKnowledgeIdsLock } from "../store";
import type { ImportContext } from "./candidates";
import { readImportLedger, undoneImports, writeImportEntry } from "./ledger";
import type { ImportCreated, ImportEntry, ImportLedgerEntry, ImportRemoved } from "./ledger-schema";

export type ImportUndone = { undoes: string; removed: ImportRemoved[]; reopened: string[]; ledger: string };
export type ImportUndoPreview = Omit<ImportUndone, "ledger"> & { dryRun: true };
export type ImportUndoOptions = { clock?: Clock };

type UndoPlan = { target: ImportEntry; remove: ImportCreated[] };

const HISTORY_HINT = "Every 'ari memory --import --apply' writes an entry to the import ledger";
const UNDO_HINT =
  "Nothing was changed. Undo the later sleep entry first with 'ari memory --sleep --undo', or restore the file from git";
const LOCAL_UNDO_HINT =
  "Nothing was changed. Run 'ari memory <id> --unarchive' on an archived local entry, or delete its file; for a committed entry undo the later sleep entry first with 'ari memory --sleep --undo', or restore the file from git";
const KNOWLEDGE_DIRECTORY = "knowledge";

export async function undoImport(
  context: ImportContext,
  id: string | undefined,
  options: ImportUndoOptions = {},
): Promise<ImportUndone> {
  const at = (options.clock ?? systemClock)();
  const state = await stateDirectory(context.root);
  return withImportLock(context.local, () =>
    withSleepLock(state, () =>
      withKnowledgeIdsLock(state, () =>
        withLocalLock(context.local, () => {
          const plan = planUndo(context, id);
          for (const item of plan.remove) rmSync(pathOf(context, item), { force: true });
          const view = viewOf(plan);
          const entry = writeImportEntry(context.local, at, { ...view, kind: "undo" });
          return { ...view, ledger: entry.id };
        }),
      ),
    ),
  );
}

export function previewImportUndo(context: ImportContext, id: string | undefined): ImportUndoPreview {
  return { ...viewOf(planUndo(context, id)), dryRun: true };
}

function planUndo(context: ImportContext, id: string | undefined): UndoPlan {
  const target = chooseTarget(readImportLedger(context.local), id);
  const problems: string[] = [];
  let localChanged = false;
  const here = canonical(context.root);
  const elsewhere = canonical(target.worktree) !== here && existsSync(target.worktree);
  const remove = target.created.filter((item) => {
    const current = hashOfFile(pathOf(context, item));
    if (current === item.sha256) return true;
    if (current === null) {
      if (item.tier === "committed" && elsewhere) {
        problems.push(`${item.id} was written in ${target.worktree}; run the undo there`);
      }
      return false;
    }
    problems.push(`${labelOf(context, item)} changed after the import created it`);
    localChanged ||= item.tier === "local";
    return false;
  });
  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join("\n");
    const hint = localChanged ? LOCAL_UNDO_HINT : UNDO_HINT;
    throw new Exit(`Cannot undo import ${target.id}; ${problems.length} problem(s):\n${list}`, hint);
  }
  return { remove, target };
}

function chooseTarget(entries: readonly ImportLedgerEntry[], id: string | undefined): ImportEntry {
  const undone = undoneImports(entries);
  if (id === undefined) {
    const latest = entries.findLast((entry): entry is ImportEntry => entry.kind === "import" && !undone.has(entry.id));
    if (latest !== undefined) return latest;
    throw new Exit("The import ledger has no import that is not undone yet", HISTORY_HINT);
  }
  const found = isTimestampId(id) ? entries.find((entry) => entry.id === id) : undefined;
  if (found === undefined) {
    const known = entries.length === 0 ? "none yet" : entries.map((entry) => entry.id).join(", ");
    throw new Exit(`The import ledger has no entry "${id}"`, `Known entries: ${known}`);
  }
  if (found.kind === "undo") {
    throw new Exit(
      `Import ledger entry ${id} records an undo itself`,
      "Run 'ari memory --import --undo' to undo the latest import",
    );
  }
  const by = undone.get(id);
  if (by !== undefined) throw new Exit(`Import ${id} was already undone by ${by}`, HISTORY_HINT);
  return found;
}

function viewOf({ remove, target }: UndoPlan): Omit<ImportUndone, "ledger"> {
  return {
    removed: remove.map(({ id, sha256, tier }) => ({ id, sha256, tier })),
    reopened: [...new Set(target.files.map((file) => file.sha256))].sort(compareStrings),
    undoes: target.id,
  };
}

function pathOf(context: ImportContext, item: ImportCreated): string {
  return item.tier === "local" ? localPath(context.local, item.id) : knowledgePath(context.root, item.id);
}

function labelOf(context: ImportContext, item: ImportCreated): string {
  return item.tier === "local"
    ? `${item.id} (${pathOf(context, item)})`
    : `${ARI_DIRECTORY}/${KNOWLEDGE_DIRECTORY}/${item.id}.md`;
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

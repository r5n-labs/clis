import { lstatSync } from "node:fs";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { AriConfig, KnowledgeEntry, KnowledgeKind } from "../domain/types";
import { readWrittenGlobList, withValidation } from "../domain/validate";
import { systemClock } from "./clock";
import {
  activeSources,
  activeSuccessor,
  allocateId,
  archived,
  budgetFor,
  dateOf,
  type EntryDraft,
  entryFrom,
  isProtected,
  KNOWLEDGE_ARCHIVED,
  noteDraft,
  requireChangeableEntry,
  requireProtectedRoom,
} from "./knowledge";
import { entryTexts, withCommittable } from "./privacy-guard";
import { commitRetirements, plannedCreations, plannedRetirements, type Retirement } from "./sleep-changes";
import { carryOutLogged, pruneLedger, withSleepLock, withWarnings, writeLedger } from "./sleep-ledger";
import {
  knowledgeIds,
  knowledgePath,
  readConfig,
  stateDirectory,
  withKnowledgeIdsLock,
  writeKnowledgeEntry,
} from "./store";

export type SupersedeInput = { kind?: KnowledgeKind; scope?: readonly string[]; text: string };
export type SupersedeOptions = { force?: boolean };
export type SupersededLink = { id: string; supersededBy: string };
export type SupersedeResult = {
  entry: KnowledgeEntry;
  superseded: SupersededLink[];
  ledger: string;
  warnings?: string[];
};

const KNOWLEDGE_PROTECTED = "KnowledgeProtected";
const LEDGER_REASON = "ari note --supersedes";

export async function supersedeEntry(
  root: string,
  oldId: string,
  input: SupersedeInput,
  options: SupersedeOptions = {},
): Promise<SupersedeResult> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const at = systemClock();
  const force = options.force === true;
  const draft = supersedingDraft(config, supersedable(root, oldId, force), input);
  const sources = activeSources(root, state);
  const budget = budgetFor(config.knowledge.maxBytes, sources);
  const guard = await withCommittable(root, entryTexts(draft, "The entry", "The scope"));
  return withSleepLock(state, () => {
    const { entry, ledger } = withKnowledgeIdsLock(state, () =>
      guard(() => {
        const old = supersedable(root, oldId, force);
        requireProtectedRoom(root, draft, budget, [old.id]);
        const id = freeId(root, draft);
        const created = entryFrom(draft, { created: dateOf(at), id, sources, supersedes: [old.id] });
        const retirement: Retirement = { after: archived(old, id), reason: "merge" };
        const logged = writeLedger(state, at, {
          archived: plannedRetirements(root, [retirement]),
          created: plannedCreations([{ entry: created, notes: [], origin: "merge", replaces: [old.id], task: null }]),
          forced: force,
          kind: "apply",
          promoted: [],
          proposal: null,
          pruned: [],
          reason: `${LEDGER_REASON} ${old.id}`,
        });
        carryOutLogged(logged, () => {
          writeKnowledgeEntry(root, created);
          commitRetirements(root, [retirement]);
        });
        return { entry: created, ledger: logged };
      }),
    );
    const result = { entry, ledger: ledger.id, superseded: [{ id: oldId, supersededBy: entry.id }] };
    return withWarnings<SupersedeResult>(result, pruneLedger(state, ledger.id));
  });
}

function freeId(root: string, draft: EntryDraft): string {
  const taken = new Set(knowledgeIds(root));
  for (;;) {
    const id = allocateId(draft, taken);
    if (lstatSync(knowledgePath(root, id), { throwIfNoEntry: false }) === undefined) return id;
  }
}

function supersedable(root: string, id: string, force: boolean): KnowledgeEntry {
  const entry = requireChangeableEntry(root, id);
  if (entry.status === "archived") {
    const holds = activeSuccessor(root, entry);
    throw new Exit(
      `Knowledge entry "${id}" is already archived`,
      holds === null
        ? `Run 'ari memory ${id} --unarchive' first, or write a plain 'ari note --global' entry`
        : `It is superseded by "${holds}"; pass --supersedes ${holds} to correct the entry that holds now`,
      FAILURE_EXIT_CODE,
      { tag: KNOWLEDGE_ARCHIVED },
    );
  }
  if (force || !isProtected(entry)) return entry;
  throw new Exit(
    `Knowledge entry "${id}" is a ${entry.kind}; ${entry.kind} entries are superseded only on purpose`,
    `Add --force to the same 'ari note --global --supersedes ${id}' command if the new entry replaces it on purpose`,
    FAILURE_EXIT_CODE,
    { tag: KNOWLEDGE_PROTECTED },
  );
}

function supersedingDraft(config: AriConfig, old: KnowledgeEntry, input: SupersedeInput): EntryDraft {
  const scope = input.scope === undefined ? inheritedScope(old) : [...input.scope];
  return noteDraft(config, { kind: input.kind ?? old.kind, scope, text: input.text });
}

function inheritedScope(old: KnowledgeEntry): string[] {
  return withValidation("note", `The scope is inherited from "${old.id}"; pass --scope to replace it`, () =>
    readWrittenGlobList(old.scope, "note.scope"),
  );
}

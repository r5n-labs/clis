import { Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { serialiseEntry } from "../../domain/knowledge";
import type { KnowledgeEntry, KnowledgeKind } from "../../domain/types";
import { type Clock, systemClock } from "../clock";
import { allocateId, dateOf, entryFrom } from "../knowledge";
import { localIdFor, localIds, withImportLock, withLocalLock, writeLocalEntry } from "../local-knowledge";
import { committedTexts, exemptionRevision, heldLocalTier, type LocalTier, localTierWith } from "../privacy-guard";
import {
  knowledgeIds,
  listKnowledge,
  readConfig,
  stateDirectory,
  withKnowledgeIdsLock,
  writeKnowledgeEntry,
} from "../store";
import type { ImportContext } from "./candidates";
import { writeImportEntry } from "./ledger";
import type { ImportCreated, ImportedFile, ImportTier } from "./ledger-schema";
import {
  IMPORT_PROPOSAL_HINT,
  type ImportProposal,
  proposalPathProblem,
  proposalProblems,
  readImportProposalFile,
} from "./proposal";
import { claudeSource, type ImportState, readImportState } from "./status";

export type CreatedImport = { id: string; kind: KnowledgeKind; tier: ImportTier; from: string[] };
export type ImportApplied = { ledger: string; created: CreatedImport[]; imported: string[]; rejected: string[] };
export type ImportPreview = Omit<ImportApplied, "ledger"> & { dryRun: true };
export type ImportApplyOptions = { from?: string; clock?: Clock };

type Planned = { entry: KnowledgeEntry; tier: ImportTier; from: string[] };
type Checked = { proposal: ImportProposal; sha256: string; state: ImportState; directory: string };

export async function applyImport(
  context: ImportContext,
  file: string,
  options: ImportApplyOptions = {},
): Promise<ImportApplied> {
  const { local, root } = context;
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const pathProblem = await proposalPathProblem(root, file);
  const at = (options.clock ?? systemClock)();
  const committed = await committedTexts(root, await exemptionRevision(root));
  check(context, file, config.knowledge, pathProblem, options.from, localTierWith(local, committed, true));
  return withImportLock(local, () =>
    withKnowledgeIdsLock(state, () =>
      withLocalLock(local, () => {
        const tier = heldLocalTier(local, committed, true);
        const checked = check(context, file, config.knowledge, pathProblem, options.from, tier);
        const planned = plan(context, checked.proposal, dateOf(at));
        const entry = writeImportEntry(local, at, {
          created: planned.map(createdRecord),
          directory: checked.directory,
          files: decidedFiles(checked),
          kind: "import",
          proposal: { sha256: checked.sha256 },
          reason: checked.proposal.reason,
          source: "claude",
          worktree: root,
        });
        try {
          for (const item of planned) {
            if (item.tier === "local") writeLocalEntry(local, item.entry);
            else writeKnowledgeEntry(root, item.entry);
          }
        } catch (error) {
          throw new Exit(
            `Import ${entry.id} stopped half way: ${errorMessage(error)}`,
            `Run 'ari memory --import --undo ${entry.id}' to reverse what it wrote, then run the command again`,
            FAILURE_EXIT_CODE,
            { cause: error, tag: "ImportInterrupted" },
          );
        }
        return { ...viewOf(planned, checked.proposal), ledger: entry.id };
      }),
    ),
  );
}

export async function previewImport(
  context: ImportContext,
  file: string,
  options: ImportApplyOptions = {},
): Promise<ImportPreview> {
  const config = readConfig(context.root);
  const pathProblem = await proposalPathProblem(context.root, file);
  const at = (options.clock ?? systemClock)();
  const committed = await committedTexts(context.root, await exemptionRevision(context.root));
  const tier = localTierWith(context.local, committed, true);
  const checked = check(context, file, config.knowledge, pathProblem, options.from, tier);
  return { ...viewOf(plan(context, checked.proposal, dateOf(at)), checked.proposal), dryRun: true };
}

function check(
  context: ImportContext,
  file: string,
  limits: { maxBytes: number; maxEntryBytes: number },
  pathProblem: string | null,
  from: string | undefined,
  tier: LocalTier,
): Checked {
  const read = readImportProposalFile(file, limits.maxEntryBytes);
  const state = readImportState({ ...context, from });
  const { directory } = state.location;
  if (directory === null) {
    throw new Exit(
      `ari found no Claude Code memory directory; it looked in ${state.location.looked.join(", ")}`,
      "Pass --from <dir> to name the directory",
    );
  }
  const problems = [
    ...(pathProblem === null ? [] : [pathProblem]),
    ...read.problems,
    ...proposalProblems(read.proposal, {
      committed: listKnowledge(context.root),
      directory,
      files: state.files,
      tier,
      maxBytes: limits.maxBytes,
    }),
  ];
  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join("\n");
    throw new Exit(`The import proposal has ${problems.length} problem(s):\n${list}`, IMPORT_PROPOSAL_HINT);
  }
  return { directory, proposal: read.proposal, sha256: read.sha256, state };
}

function plan(context: ImportContext, proposal: ImportProposal, created: string): Planned[] {
  const committed = new Set(knowledgeIds(context.root));
  const local = new Set(localIds(context.local));
  return proposal.entries.map((item) => {
    const from = [...new Set(item.from)];
    const draft = { kind: item.kind, scope: item.scope, text: item.text };
    const id = item.local ? localIdFor(item.text, local) : allocateId(draft, committed);
    const entry = entryFrom(draft, { created, id, sources: from.map(claudeSource), supersedes: [] });
    return { entry, from, tier: item.local ? "local" : "committed" };
  });
}

function createdRecord({ entry, from, tier }: Planned): ImportCreated {
  return { from, id: entry.id, kind: entry.kind, sha256: sha256Hex(serialiseEntry(entry)), tier };
}

function decidedFiles({ proposal, state }: Checked): ImportedFile[] {
  const imported = new Set(proposal.entries.flatMap((entry) => entry.from));
  const rejected = new Set(proposal.rejected);
  return state.files.flatMap((file): ImportedFile[] => {
    const { name, sha256 } = file;
    if (sha256 === null || file.skipped !== null) return [];
    if (imported.has(sha256)) return [{ decision: "imported", name, sha256 }];
    if (rejected.has(sha256)) return [{ decision: "rejected", name, sha256 }];
    return [];
  });
}

function viewOf(planned: readonly Planned[], proposal: ImportProposal): Omit<ImportApplied, "ledger"> {
  const imported = [...new Set(planned.flatMap((item) => item.from))].sort(compareStrings);
  return {
    created: planned.map(({ entry, from, tier }) => ({ from, id: entry.id, kind: entry.kind, tier })),
    imported,
    rejected: [...new Set(proposal.rejected)].sort(compareStrings),
  };
}

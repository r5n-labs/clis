import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { markNotesPromoted } from "../domain/record";
import type { AriConfig, KnowledgeEntry, KnowledgeKind } from "../domain/types";
import { type Clock, systemClock } from "./clock";
import { allocateId, archived, dateOf, type EntryDraft, type EntryOrigin, entryFrom } from "./knowledge";
import { localDirectory, withLocalLock } from "./local-knowledge";
import { committedTexts, exemptionRevision, heldLocalTier, type LocalTier, readLocalTier } from "./privacy-guard";
import {
  type Creation,
  commitRetirements,
  type EntryChange,
  entryChanges,
  plannedCreations,
  plannedRetirements,
  type Retirement,
} from "./sleep-changes";
import { carryOutLogged, pruneLedger, withSleepLock, withWarnings, writeLedger } from "./sleep-ledger";
import type { PromotedNotes } from "./sleep-ledger-types";
import {
  budgetProblems,
  committedTextProblems,
  PROPOSAL_HINT,
  type Proposal,
  proposalProblems,
  readProposalFile,
} from "./sleep-proposal";
import { type RehearsalProblem, rehearsalMessage, rehearse } from "./sleep-rehearsal";
import { doneTasks } from "./sleep-usage";
import {
  knowledgeIds,
  listKnowledge,
  readConfig,
  stateDirectory,
  listTasks as storedTasks,
  updateRecord,
  withKnowledgeIdsLock,
  writeKnowledgeEntry,
} from "./store";

export type CreatedEntry = { id: string; kind: KnowledgeKind; origin: "merge" | "promotion" };
export type AppliedProposal = {
  created: CreatedEntry[];
  archived: { id: string; supersededBy: string | null }[];
  promoted: PromotedNotes[];
  ledger: string;
  warnings?: string[];
};
export type ProposalPreview = Omit<AppliedProposal, "ledger" | "warnings"> & { dryRun: true; changes: EntryChange[] };
export type ApplyOptions = { force?: boolean; clock?: Clock };

type Checked = { proposal: Proposal; sha256: string; entries: Map<string, KnowledgeEntry> };
type Plan = { creations: Creation[]; retirements: Retirement[] };
type Create = (draft: EntryDraft, origin: Omit<EntryOrigin, "id">) => KnowledgeEntry;

export async function applyProposal(root: string, file: string, options: ApplyOptions = {}): Promise<AppliedProposal> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const at = (options.clock ?? systemClock)();
  const force = options.force === true;
  const local = await localDirectory(root);
  const committed = await committedTexts(root, await exemptionRevision(root));
  return withSleepLock(state, () => {
    const { entry, plan, proposal } = withKnowledgeIdsLock(state, () =>
      withLocalLock(local, () => {
        const { entries, proposal, sha256 } = check(root, file, config, force, heldLocalTier(local, committed));
        const plan = planned(root, proposal, entries, at);
        const entry = writeLedger(state, at, {
          archived: plannedRetirements(root, plan.retirements),
          created: plannedCreations(plan.creations),
          forced: force,
          kind: "apply",
          promoted: promotedNotes(proposal),
          proposal: { sha256 },
          pruned: [],
          reason: proposal.reason,
        });
        carryOutLogged(entry, () => {
          for (const { entry: created } of plan.creations) writeKnowledgeEntry(root, created);
        });
        return { entry, plan, proposal };
      }),
    );
    carryOutLogged(entry, () => {
      commitRetirements(root, plan.retirements);
      for (const { notes, task } of proposal.promotions) {
        updateRecord(root, state, task, (fresh) => markNotesPromoted(fresh, notes));
      }
    });
    return withWarnings<AppliedProposal>({ ...viewOf(plan, proposal), ledger: entry.id }, pruneLedger(state, entry.id));
  });
}

export async function previewProposal(
  root: string,
  file: string,
  options: ApplyOptions = {},
): Promise<ProposalPreview> {
  const config = readConfig(root);
  const at = (options.clock ?? systemClock)();
  const { entries, proposal } = check(root, file, config, options.force === true, await readLocalTier(root));
  const plan = planned(root, proposal, entries, at);
  return { ...viewOf(plan, proposal), changes: entryChanges(root, plan.retirements, plan.creations), dryRun: true };
}

function planned(root: string, proposal: Proposal, entries: ReadonlyMap<string, KnowledgeEntry>, at: string): Plan {
  const taken = new Set(knowledgeIds(root));
  return materialise(proposal, entries, dateOf(at), (draft, origin) =>
    entryFrom(draft, { ...origin, id: allocateId(draft, taken) }),
  );
}

function check(root: string, file: string, config: AriConfig, force: boolean, tier: LocalTier): Checked {
  const { proposal, sha256 } = readProposalFile(file, config);
  const entries = new Map(listKnowledge(root).map((entry) => [entry.id, entry]));
  const { tasks } = storedTasks(root, config);
  const records = new Map(tasks.map((task) => [task.contract.id, task.record]));
  const problems = [
    ...proposalProblems(proposal, entries, records, force),
    ...committedTextProblems(proposal, tier),
    ...budgetProblems(proposal, entries, config.knowledge.maxBytes),
  ];
  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join("\n");
    throw new Exit(`The sleep proposal has ${problems.length} problem(s):\n${list}`, PROPOSAL_HINT);
  }
  const window = config.knowledge.rehearsalTasks;
  const lost = force ? [] : rehearse(proposal, entries, tasks, window);
  if (lost.length > 0) throw rehearsalFailure(lost, Math.min(window, doneTasks(tasks).length));
  return { entries, proposal, sha256 };
}

function rehearsalFailure(lost: readonly RehearsalProblem[], rehearsed: number): Exit {
  const list = lost.map((problem) => `  - ${rehearsalMessage(problem)}`).join("\n");
  return new Exit(
    `The sleep proposal fails the rehearsal against the last ${rehearsed} done task(s):\n${list}`,
    "Keep those entries out of the proposal, merge them into a successor, or run 'ari memory --sleep --apply <file> --force' to apply it anyway",
  );
}

function materialise(
  proposal: Proposal,
  entries: ReadonlyMap<string, KnowledgeEntry>,
  created: string,
  create: Create,
): Plan {
  const creations: Creation[] = [];
  const retirements: Retirement[] = [];
  for (const merge of proposal.merges) {
    const replaced = merge.replace.map((id) => entries.get(id)).filter((entry) => entry !== undefined);
    const sources = [...new Set(replaced.flatMap((entry) => entry.sources))].sort(compareStrings);
    const entry = create(merge.entry, { created, sources, supersedes: [...merge.replace] });
    creations.push({ entry, notes: [], origin: "merge", replaces: [...merge.replace], task: null });
    retirements.push(...replaced.map((before) => ({ after: archived(before, entry.id), reason: "merge" as const })));
  }
  for (const promotion of proposal.promotions) {
    const entry = create(promotion.entry, { created, sources: [promotion.task], supersedes: [] });
    creations.push({ entry, notes: [...promotion.notes], origin: "promotion", replaces: [], task: promotion.task });
  }
  for (const id of proposal.archive) {
    const entry = entries.get(id);
    if (entry !== undefined) retirements.push({ after: archived(entry, null), reason: "proposal" });
  }
  return { creations, retirements };
}

function promotedNotes(proposal: Proposal): PromotedNotes[] {
  return proposal.promotions.map((promotion) => ({ notes: [...promotion.notes], task: promotion.task }));
}

function viewOf(plan: Plan, proposal: Proposal): Omit<AppliedProposal, "ledger" | "warnings"> {
  return {
    archived: plan.retirements.map(({ after }) => ({ id: after.id, supersededBy: after.supersededBy })),
    created: plan.creations.map(({ entry, origin }) => ({ id: entry.id, kind: entry.kind, origin })),
    promoted: promotedNotes(proposal),
  };
}

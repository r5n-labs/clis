import type { Act } from "./reference-guard";
import { inboxActs } from "./reference-inbox";
import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Json = Record<string, unknown>;
type Decision = Json & { id: string; kind: string };
type Shown = { decision: Decision; frozen: Json; record: Json; stage: string | null };
type Told = (record: Json) => unknown;
type AskedProposal = { text: string; times: string[] };

const PARSER_WORDS = /(?:JSON Parse error: |Unexpected end of JSON).*$/;
const NO_JSON = "JSON Parse error: <words>";
const UNSIGNED = "alone";
const GUARDED = "shown";

let shown: Shown | null = null;

const worded = (text: string): string => text.replace(PARSER_WORDS, NO_JSON);

function known(): Shown {
  if (shown === null) throw new Error("Nothing was shown");
  return shown;
}

function altered(own: Shown, path: string, value: unknown): Shown {
  const copy = structuredClone(own) as unknown as Json;
  const [first = "", second] = path.split(".");
  const holder = second === undefined ? copy : (copy[first] as Json);
  const key = second ?? first;
  if (value === undefined) delete holder[key];
  else holder[key] = value;
  return copy as unknown as Shown;
}

export async function approvalActs(root: string, told: Told): Promise<Record<string, Act>> {
  const { displayedSigner, lastAsked } = await loadSource("services/approvals/displayed.ts");
  const { isStale } = await loadSource("services/approvals/proposal-schema.ts");
  const proposals = await loadSource("services/approvals/proposals.ts");
  const { recordDecision, rehearseDecision } = await loadSource("services/approvals/record.ts");
  const state = await loadSource("services/approvals/state.ts");
  const { decisionSigner } = await loadSource("services/decisions/recording.ts");
  const { readRecord } = await loadSource("services/store.ts");

  const signerFor = async (id: string, how: string, kept: string | undefined) => {
    const signer = how === UNSIGNED ? null : await decisionSigner(root, id);
    return signer !== null && how === GUARDED ? displayedSigner(signer, known(), kept) : signer;
  };
  const stale = (proposal: { task: string }) => {
    try {
      return isStale(proposal, readRecord(root, proposal.task));
    } catch {
      return null;
    }
  };
  return {
    ...(await inboxActs(root)),
    alter: (path, ...value: unknown[]) => {
      shown = altered(known(), path, value[0]);
    },
    decidable: async (decision: Decision, movedBase) => {
      const present = state.readTaskState(root, decision.id);
      const stage = state.stageToDecide(present, decision.kind);
      await state.requireDecidable(present, decision, stage, movedBase ?? null);
      return stage?.name ?? null;
    },
    decide: async (given: Decision | null, how, kept) => {
      const decision = given ?? known().decision;
      const signer = await signerFor(decision.id, how, kept ?? undefined);
      const { record, ...recorded } = await recordDecision(root, decision, signer);
      return { ...recorded, task: told(record) };
    },
    proposals: async () => {
      const listing = await proposals.readProposals(root);
      const tasks = [...new Set(listing.proposals.map(({ task }: { task: string }) => task))] as string[];
      return {
        of: Object.fromEntries(tasks.map((task) => [task, proposals.proposalsOf(listing.proposals, task)])),
        proposals: listing.proposals,
        stale: listing.proposals.map(stale),
        warnings: listing.warnings.map(worded),
      };
    },
    rehearse: (decision) => rehearseDecision(root, decision),
    sameState: (kept) => state.requireSameState(root, known(), kept ?? undefined),
    settleProposal: async (id, kind) => {
      const warning = await proposals.settleProposal(root, readRecord(root, id), kind);
      return warning === null ? null : worded(warning);
    },
    show: async (decision: Decision) => {
      const present = state.readTaskState(root, decision.id);
      const { record } = present.stored.task;
      const stage = state.stageToDecide(present, decision.kind);
      const frozen = await state.frozenState(present, decision, stage);
      shown = { decision, frozen, record, stage: stage?.name ?? null };
      return { asked: lastAsked(record), frozen, stage: shown.stage };
    },
    withdrawProposals: (task) => proposals.withdrawProposals(root, task),
    writeProposal: (proposal) => proposals.writeProposal(root, proposal),
  };
}

export const approvalQueries: Record<string, Query> = {
  "decision-codes": async () => {
    const { itemCode } = await loadSource("services/approvals/digest.ts");
    return inputLines((view: string) => itemCode(JSON.parse(view)));
  },
  "decision-proposals": async () => {
    const { isStale, parseProposal, proposalBasis } = await loadSource("services/approvals/proposal-schema.ts");
    const { stableStringify } = await loadSource("domain/json.ts");
    return inputLines(({ text, times }: AskedProposal) => {
      const record = { history: times.map((at) => ({ at })) };
      const value: unknown = JSON.parse(text);
      return outcome(() => {
        const proposal = parseProposal(value);
        const answer = [proposal, proposalBasis(record), isStale(proposal, record)];
        return JSON.parse(stableStringify(answer)) as unknown;
      });
    });
  },
  "given-codes": async () => {
    const { commandFor, readCode } = await loadSource("services/approvals/digest.ts");
    return inputLines((words: string[]) => JSON.stringify([commandFor(words), ...words.map(readCode)]));
  },
};

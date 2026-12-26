import { Exit, errorCode } from "@r5n/cli-core";
import { hashContract } from "../../domain/contract";
import { sha256Hex } from "../../domain/hash";
import { stableStringify } from "../../domain/json";
import { isWaiting } from "../../domain/outcomes";
import { availablePacks, gatesHash, resolvePack } from "../../domain/packs";
import { amend, approve, blockedByRun, type FrozenHashes, resolve } from "../../domain/record";
import type { AriConfig, Pack, Stage, TaskRecord, TaskStatus } from "../../domain/types";
import { requireDoneChange } from "../done-amendment";
import { currentStage, reviewedState, scopedTestHashes } from "../gates";
import { fileHashes, gitUserName, mergeBase, resolveCommit } from "../repo";
import type { StoredTask } from "../store";
import { itemCode } from "./digest";
import { isStale, type Proposal, type ProposalKind } from "./proposal-schema";
import type { TaskProposals } from "./proposals";

export type InboxKind = "config" | "contract" | "answer" | "stage";
export type InboxSource = "state" | "proposal";
export type InboxNeed = "answer" | "reason";
export type InboxProposal = { author: string; proposedAt: string };
export type InboxItem = {
  code: string | null;
  kind: InboxKind;
  task: string | null;
  stage: string | null;
  worktree: string;
  source: InboxSource;
  acceptable: boolean;
  needs: InboxNeed | null;
  reason: string | null;
  lines: string[];
  proposal: InboxProposal | null;
};
export type HeldTask = {
  root: string;
  holder: string;
  stored: StoredTask;
  config: AriConfig;
  projectPacks: Pack[];
  proposals: TaskProposals;
};
export type ProposedText = { text: string; onto?: string };

type TaskKind = Exclude<InboxKind, "config">;
type FrozenPart = "contract" | "gates" | "locks" | "tests" | "base" | "artifacts" | "tree";
type FrozenState = Partial<Record<FrozenPart, string | null>>;
type Classified = { held: HeldTask; stage: Stage | null; by: string | null };
type Shown = { kind: TaskKind; lines: string[]; proposal: Proposal | undefined };

export const VIEW_VERSION = 1;
export const OCCUPYING_STATUSES: ReadonlySet<TaskStatus> = new Set(["active", "blocked"]);

const DRIFT_STATUSES: ReadonlySet<TaskStatus> = new Set(["active", "blocked", "done"]);
const DONE: TaskStatus = "done";
const PENDING_TEXT = "pending";
const PENDING_BASE = "pending";
const SHORT_HASH = 12;
const NO_HASH = "none";
const UNFROZEN: FrozenHashes = { contractHash: "", gatesHash: null, lockHashes: {}, stageTestHashes: {} };
const NEEDS: Record<TaskKind, InboxNeed | null> = { answer: "answer", contract: "reason", stage: null };
const NO_ONE = "nobody";
const CONTRACT_FIRST = "accept the changed contract first: an approval needs the frozen contract and gates";
const NO_APPROVER = "git user.name is not set in this worktree, so an approval would name nobody";

export async function taskItems(held: HeldTask): Promise<InboxItem[]> {
  const { record } = held.stored.task;
  const stage = stageOf(held);
  const changes = contractChanges(held);
  const waiting = stage !== null && isWaiting(record, stage.name);
  const by = waiting ? await gitUserName(held.root) : null;
  const classified: Classified = { by, held, stage };
  const approval = [
    `approve stage ${stage?.name ?? ""} as ${by ?? NO_ONE}`,
    ...(changes.length === 0 ? [] : [CONTRACT_FIRST]),
  ];
  const { answer, contract } = held.proposals;
  const listsContract = changes.length > 0 || contract !== undefined;
  const listsAnswer = record.status === "blocked" || answer !== undefined;
  return [
    ...(listsContract ? [await taskItem(classified, { kind: "contract", lines: changes, proposal: contract })] : []),
    ...(listsAnswer
      ? [await taskItem(classified, { kind: "answer", lines: answerLines(record), proposal: answer })]
      : []),
    ...(waiting ? [await taskItem(classified, { kind: "stage", lines: approval, proposal: undefined })] : []),
  ];
}

export async function proposalRefusal(
  held: HeldTask,
  kind: ProposalKind,
  proposed: ProposedText,
): Promise<string | null> {
  return refusalOf(kind, { by: null, held, stage: null }, proposed);
}

export function contractDrifted({ contractText, task }: StoredTask): boolean {
  const { contractHash } = task.record;
  return contractHash !== null && hashContract(contractText) !== contractHash;
}

async function taskItem(classified: Classified, { kind, lines, proposal }: Shown): Promise<InboxItem> {
  const { by, held, stage } = classified;
  const { record } = held.stored.task;
  const proposed = proposedText(proposal);
  const shown: InboxItem = {
    acceptable: true,
    code: null,
    kind,
    lines: [...lines, ...proposalLines(proposal)],
    needs: proposal === undefined ? NEEDS[kind] : null,
    proposal: proposal === undefined ? null : { author: proposal.author, proposedAt: proposal.proposedAt },
    reason: null,
    source: proposal === undefined ? "state" : "proposal",
    stage: stage?.name ?? null,
    task: record.id,
    worktree: held.root,
  };
  if (proposal !== undefined && isStale(proposal, record)) return refused(shown, staleReason(proposal));
  const refusal = await refusalOf(kind, classified, proposed);
  if (refusal !== null) return refused(shown, refusal);
  try {
    const frozen = await frozenState(held, kind, stage, proposed?.onto);
    const view = {
      answerSha256: kind === "answer" && proposed !== null ? sha256Hex(proposed.text) : null,
      basis: {
        lastBlockedAt: lastBlockedAt(record),
        question: record.question,
        stage: record.stage,
        status: record.status,
      },
      by,
      frozen,
      holder: held.holder,
      kind,
      onto: proposed?.onto ?? null,
      reasonSha256: kind === "contract" && proposed !== null ? sha256Hex(proposed.text) : null,
      stage: shown.stage,
      task: record.id,
      v: VIEW_VERSION,
    };
    return { ...shown, code: itemCode(view) };
  } catch (error) {
    if (isReadFailure(error)) return refused(shown, error.message);
    throw error;
  }
}

export function isReadFailure(error: unknown): error is Error {
  if (error instanceof Exit || errorCode(error) !== undefined) return true;
  return error instanceof Error && error.constructor === Error;
}

function refused(item: InboxItem, reason: string): InboxItem {
  return { ...item, acceptable: false, code: null, reason };
}

async function refusalOf(
  kind: TaskKind,
  { by, held, stage }: Classified,
  proposed: ProposedText | null,
): Promise<string | null> {
  if (kind === "stage" && by === null) return NO_APPROVER;
  const { config, root, stored } = held;
  const { task } = stored;
  try {
    dryRun(kind, task.record, stage, by ?? "", proposed);
    if (kind === "contract" && task.record.status === DONE) {
      await requireDoneChange(root, config, task, stored.contractText);
    }
    return null;
  } catch (error) {
    if (error instanceof Exit) return error.message;
    throw error;
  }
}

function dryRun(
  kind: TaskKind,
  record: TaskRecord,
  stage: Stage | null,
  by: string,
  proposed: ProposedText | null,
): void {
  const at = new Date().toISOString();
  const text = proposed?.text ?? PENDING_TEXT;
  switch (kind) {
    case "stage":
      approve(record, { artifactHashes: {}, by, stage: stage?.name ?? "", treeHash: "" }, at);
      return;
    case "answer":
      resolve(record, text, at);
      return;
    case "contract": {
      const base = proposed?.onto === undefined ? null : PENDING_BASE;
      amend(record, { ...UNFROZEN, base, reason: text, stage: null }, at);
      return;
    }
  }
}

function proposedText(proposal: Proposal | undefined): ProposedText | null {
  if (proposal === undefined) return null;
  const text = proposal.answer ?? proposal.reason ?? "";
  return proposal.onto === undefined ? { text } : { onto: proposal.onto, text };
}

function proposalLines(proposal: Proposal | undefined): string[] {
  if (proposal === undefined) return [];
  return [
    ...(proposal.answer === undefined ? [] : [`answer: ${proposal.answer}`]),
    ...(proposal.reason === undefined ? [] : [`reason: ${proposal.reason}`]),
    ...(proposal.onto === undefined ? [] : [`move the base to the merge base of HEAD and ${proposal.onto}`]),
    `proposed by ${proposal.author} at ${proposal.proposedAt}`,
  ];
}

function staleReason({ author, proposedAt }: Proposal): string {
  return `the proposal is stale: the task changed after ${author} proposed it at ${proposedAt}; propose again or withdraw it`;
}

async function frozenState(
  held: HeldTask,
  kind: TaskKind,
  stage: Stage | null,
  onto: string | undefined,
): Promise<FrozenState> {
  const { config, root, stored } = held;
  const { contract, record } = stored.task;
  const contractHash = hashContract(stored.contractText);
  switch (kind) {
    case "answer":
      return { contract: contractHash };
    case "stage": {
      if (stage === null) return { contract: contractHash };
      const reviewed = await reviewedState(root, stage, contract.id);
      return { artifacts: stableStringify(reviewed.artifactHashes), contract: contractHash, tree: reviewed.treeHash };
    }
    case "contract": {
      const started = OCCUPYING_STATUSES.has(record.status);
      const moved = started && onto !== undefined;
      return {
        base: moved ? await mergeBase(root, "HEAD", await resolveCommit(root, onto)) : null,
        contract: contractHash,
        gates: currentGates(held),
        locks: stableStringify(await fileHashes(root, contract.lock)),
        tests: started ? stableStringify(await scopedTestHashes(root, config, contract)) : null,
      };
    }
  }
}

function contractChanges(held: HeldTask): string[] {
  const { contractText, task } = held.stored;
  const { record } = task;
  if (!DRIFT_STATUSES.has(record.status) || record.contractHash === null) return [];
  const contract = hashContract(contractText);
  const gates = OCCUPYING_STATUSES.has(record.status) ? currentGates(held) : record.gatesHash;
  return [
    ...(contract === record.contractHash ? [] : [`contract ${short(record.contractHash)} -> ${short(contract)}`]),
    ...(gates === record.gatesHash ? [] : [`gates ${short(record.gatesHash)} -> ${short(gates)}`]),
  ];
}

function currentGates({ config, projectPacks, stored }: HeldTask): string | null {
  const pack = availablePacks(projectPacks).find((candidate) => candidate.name === stored.task.contract.pack);
  return pack === undefined ? null : gatesHash(pack, config);
}

function stageOf({ projectPacks, stored }: HeldTask): Stage | null {
  if (!OCCUPYING_STATUSES.has(stored.task.record.status)) return null;
  try {
    return currentStage(stored.task, resolvePack(stored.task.contract.pack, projectPacks));
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

function answerLines(record: TaskRecord): string[] {
  const question = `question: ${record.question ?? ""}`;
  return blockedByRun(record) ? [question, "asked by ari run: the answer becomes a task note"] : [question];
}

function lastBlockedAt(record: TaskRecord): string | null {
  return record.history.findLast((event) => event.type === "blocked")?.at ?? null;
}

function short(hash: string | null): string {
  return hash === null ? NO_HASH : hash.slice(0, SHORT_HASH);
}

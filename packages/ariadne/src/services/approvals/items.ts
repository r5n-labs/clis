import { Exit, errorCode } from "@r5n/cli-core";
import { hashContract } from "../../domain/contract";
import { sha256Hex } from "../../domain/hash";
import { isWaiting } from "../../domain/outcomes";
import { resolvePack } from "../../domain/packs";
import { blockedByRun } from "../../domain/record";
import type { Stage, TaskRecord, TaskStatus } from "../../domain/types";
import { currentStage } from "../gates";
import { gitUserName } from "../repo";
import type { StoredTask } from "../store";
import type { TrustStatus } from "../trust/status";
import { itemCode } from "./digest";
import { type FrozenState, lastAsked, type PendingDecision } from "./displayed";
import { isStale, type Proposal, type ProposalKind } from "./proposal-schema";
import type { TaskProposals } from "./proposals";
import { currentGates, frozenState, OCCUPYING_STATUSES, requireDecidable, type TaskState } from "./state";

export type InboxKind = "config" | "contract" | "answer" | "stage";
export type InboxSource = "state" | "proposal";
export type InboxNeed = "answer" | "reason";
export type InboxProposal = { author: string; proposedAt: string };
export type InboxItem = {
  code: string | null;
  command: string | null;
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
export type HeldTask = TaskState & { holder: string; proposals: TaskProposals };
export type ProposedText = { text: string; onto?: string };
export type TaskCandidate = {
  subject: "task";
  item: InboxItem;
  decision: PendingDecision;
  frozen: FrozenState;
  held: HeldTask;
  proposal: Proposal | null;
  afterContract: boolean;
};
export type TrustCandidate = { subject: "trust"; item: InboxItem; status: TrustStatus; worktrees: string[] };
export type Candidate = TaskCandidate | TrustCandidate;

type TaskKind = PendingDecision["kind"];
type Classified = { held: HeldTask; stage: Stage | null; by: string | null };
type Shown = { kind: TaskKind; lines: string[]; proposal: Proposal | undefined; afterContract: boolean };

export const VIEW_VERSION = 1;

const DRIFT_STATUSES: ReadonlySet<TaskStatus> = new Set(["active", "blocked", "done"]);
const PENDING_TEXT = "pending";
const PENDING_BASE = "pending";
const SHORT_HASH = 12;
const NO_HASH = "none";
const NEEDS: Record<TaskKind, InboxNeed | null> = { answer: "answer", contract: "reason", stage: null };
const NO_ONE = "nobody";
const CONTRACT_FIRST = "accept the changed contract first: an approval needs the frozen contract and gates";
const NO_APPROVER = "git user.name is not set in this worktree, so an approval would name nobody";

export async function taskCandidates(held: HeldTask): Promise<TaskCandidate[]> {
  const { record } = held.stored.task;
  const stage = stageOf(held);
  const changes = contractChanges(held);
  const changed = changes.length > 0;
  const waiting = stage !== null && isWaiting(record, stage.name);
  const by = waiting ? await gitUserName(held.root) : null;
  const approval = [`approve stage ${stage?.name ?? ""} as ${by ?? NO_ONE}`, ...(changed ? [CONTRACT_FIRST] : [])];
  const { answer, contract } = held.proposals;
  const listsContract = changed || contract !== undefined;
  const listsAnswer = record.status === "blocked" || answer !== undefined;
  const shown: Shown[] = [
    { afterContract: false, kind: "contract", lines: changes, proposal: contract },
    { afterContract: false, kind: "answer", lines: answerLines(record), proposal: answer },
    { afterContract: changed, kind: "stage", lines: approval, proposal: undefined },
  ];
  const listed: Record<TaskKind, boolean> = { answer: listsAnswer, contract: listsContract, stage: waiting };
  const candidates: TaskCandidate[] = [];
  for (const one of shown) {
    if (listed[one.kind]) candidates.push(await taskCandidate({ by, held, stage }, one));
  }
  return candidates;
}

export function isComplete({ acceptable, needs }: InboxItem): boolean {
  return acceptable && needs === null;
}

export async function proposalRefusal(
  held: HeldTask,
  kind: ProposalKind,
  proposed: ProposedText,
): Promise<string | null> {
  return refusalOf({ by: null, held, stage: null }, decisionOf(held.stored.task.record.id, kind, null, proposed));
}

export function contractDrifted({ contractText, task }: StoredTask): boolean {
  const { contractHash } = task.record;
  return contractHash !== null && hashContract(contractText) !== contractHash;
}

async function taskCandidate(classified: Classified, shown: Shown): Promise<TaskCandidate> {
  const { by, held, stage } = classified;
  const { afterContract, kind, lines } = shown;
  const proposal = shown.proposal ?? null;
  const { record } = held.stored.task;
  const proposed = proposal === null ? null : proposedText(proposal);
  const decision = decisionOf(record.id, kind, by, proposed);
  const item: InboxItem = {
    acceptable: true,
    code: null,
    command: null,
    kind,
    lines: [...lines, ...(proposal === null ? [] : proposalLines(proposal))],
    needs: proposal === null ? NEEDS[kind] : null,
    proposal: proposal === null ? null : { author: proposal.author, proposedAt: proposal.proposedAt },
    reason: null,
    source: proposal === null ? "state" : "proposal",
    stage: stage?.name ?? null,
    task: record.id,
    worktree: held.root,
  };
  const candidate: TaskCandidate = { afterContract, decision, frozen: {}, held, item, proposal, subject: "task" };
  if (proposal !== null && isStale(proposal, record)) return refused(candidate, staleReason(proposal));
  const refusal = await refusalOf(classified, decision);
  if (refusal !== null) return refused(candidate, refusal);
  try {
    const frozen = await frozenState(held, decision, stage);
    const view = {
      answerSha256: kind === "answer" && proposed !== null ? sha256Hex(proposed.text) : null,
      basis: {
        lastBlockedAt: lastAsked(record),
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
      stage: item.stage,
      task: record.id,
      v: VIEW_VERSION,
    };
    return { ...candidate, frozen, item: { ...item, code: itemCode(view) } };
  } catch (error) {
    if (isReadFailure(error)) return refused(candidate, error.message);
    throw error;
  }
}

export function isReadFailure(error: unknown): error is Error {
  if (error instanceof Exit || errorCode(error) !== undefined) return true;
  return error instanceof Error && error.constructor === Error;
}

function refused(candidate: TaskCandidate, reason: string): TaskCandidate {
  return { ...candidate, item: { ...candidate.item, acceptable: false, reason } };
}

async function refusalOf({ by, held, stage }: Classified, decision: PendingDecision): Promise<string | null> {
  if (decision.kind === "stage" && by === null) return NO_APPROVER;
  const moves = decision.kind === "contract" && decision.onto !== undefined;
  try {
    await requireDecidable(held, decision, stage, moves ? PENDING_BASE : null);
    return null;
  } catch (error) {
    if (error instanceof Exit) return error.message;
    throw error;
  }
}

function decisionOf(id: string, kind: TaskKind, by: string | null, proposed: ProposedText | null): PendingDecision {
  const text = proposed?.text ?? PENDING_TEXT;
  switch (kind) {
    case "stage":
      return { by: by ?? "", id, kind };
    case "answer":
      return { answer: text, id, kind };
    case "contract":
      return { id, kind, onto: proposed?.onto, reason: text };
  }
}

function proposedText({ answer, onto, reason }: Proposal): ProposedText {
  const text = answer ?? reason ?? "";
  return onto === undefined ? { text } : { onto, text };
}

function proposalLines({ answer, author, onto, proposedAt, reason }: Proposal): string[] {
  return [
    ...(answer === undefined ? [] : [`answer: ${answer}`]),
    ...(reason === undefined ? [] : [`reason: ${reason}`]),
    ...(onto === undefined ? [] : [`move the base to the merge base of HEAD and ${onto}`]),
    `proposed by ${author} at ${proposedAt}`,
  ];
}

function staleReason({ author, proposedAt }: Proposal): string {
  return `the proposal is stale: the task changed after ${author} proposed it at ${proposedAt}; propose again or withdraw it`;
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

function short(hash: string | null): string {
  return hash === null ? NO_HASH : hash.slice(0, SHORT_HASH);
}

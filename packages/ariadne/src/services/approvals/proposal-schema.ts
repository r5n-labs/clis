import type { TaskRecord } from "../../domain/types";
import {
  readEnum,
  readNonEmptyString,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readRequired,
  ValidationError,
} from "../../domain/validate";
import { isTaskId } from "../store";

export type ProposalKind = "answer" | "contract";
export type ProposalAuthor = "agent" | "run";
export type ProposalBasis = { historyLength: number; lastEventAt: string | null };
export type Proposal = {
  v: typeof PROPOSAL_VERSION;
  task: string;
  kind: ProposalKind;
  worktree: string;
  author: ProposalAuthor;
  answer?: string;
  reason?: string;
  onto?: string;
  basis: ProposalBasis;
  proposedAt: string;
};

export const PROPOSAL_VERSION = 1;
export const PROPOSAL_KINDS: readonly ProposalKind[] = ["answer", "contract"];

const AUTHORS: readonly ProposalAuthor[] = ["agent", "run"];
const PROPOSAL_KEYS = ["v", "task", "kind", "worktree", "author", "answer", "reason", "onto", "basis", "proposedAt"];
const BASIS_KEYS = ["historyLength", "lastEventAt"];
const ROOT = "proposal";
const KIND_NAMES: Record<ProposalKind, string> = { answer: "an answer proposal", contract: "a contract proposal" };

export function parseProposal(value: unknown): Proposal {
  const raw = readObject(value, ROOT, PROPOSAL_KEYS);
  if (raw.v !== PROPOSAL_VERSION) throw new ValidationError(`${ROOT}.v must be ${PROPOSAL_VERSION}`);
  const task = readRequired(raw.task, `${ROOT}.task`, readNonEmptyString);
  if (!isTaskId(task)) throw new ValidationError(`${ROOT}.task must be a task id`);
  const kind = readRequired(raw.kind, `${ROOT}.kind`, (item, path) => readEnum(PROPOSAL_KINDS, item, path));
  const common = {
    author: readRequired(raw.author, `${ROOT}.author`, (item, path) => readEnum(AUTHORS, item, path)),
    basis: readRequired(raw.basis, `${ROOT}.basis`, readBasis),
    kind,
    proposedAt: readRequired(raw.proposedAt, `${ROOT}.proposedAt`, readNonEmptyString),
    task,
    v: PROPOSAL_VERSION,
    worktree: readRequired(raw.worktree, `${ROOT}.worktree`, readNonEmptyString),
  } as const;
  switch (kind) {
    case "answer":
      refuseKeys(raw, ["reason", "onto"], kind);
      return { ...common, answer: readRequired(raw.answer, `${ROOT}.answer`, readNonEmptyString) };
    case "contract": {
      refuseKeys(raw, ["answer"], kind);
      const reason = readRequired(raw.reason, `${ROOT}.reason`, readNonEmptyString);
      const onto = raw.onto === undefined ? {} : { onto: readNonEmptyString(raw.onto, `${ROOT}.onto`) };
      return { ...common, reason, ...onto };
    }
  }
}

export function proposalBasis(record: TaskRecord): ProposalBasis {
  return { historyLength: record.history.length, lastEventAt: record.history.at(-1)?.at ?? null };
}

export function isStale(proposal: Proposal, record: TaskRecord): boolean {
  const basis = proposalBasis(record);
  return proposal.basis.historyLength !== basis.historyLength || proposal.basis.lastEventAt !== basis.lastEventAt;
}

function readBasis(value: unknown, path: string): ProposalBasis {
  const raw = readObject(value, path, BASIS_KEYS);
  return {
    historyLength: readRequired(raw.historyLength, `${path}.historyLength`, readNonNegativeInteger),
    lastEventAt: readNullableString(raw.lastEventAt, `${path}.lastEventAt`),
  };
}

function refuseKeys(raw: Record<string, unknown>, keys: readonly string[], kind: ProposalKind): void {
  const extra = keys.find((key) => raw[key] !== undefined);
  if (extra !== undefined) throw new ValidationError(`${ROOT}.${extra} does not belong to ${KIND_NAMES[kind]}`);
}

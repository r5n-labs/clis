import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { errorCode, errorMessage, writeFileAtomically } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import type { TaskRecord } from "../../domain/types";
import { ValidationError } from "../../domain/validate";
import { PRIVATE_FILE_MODE, restrictDirectory } from "../private-files";
import { withLock } from "../record-lock";
import { commonGitPath } from "../repo";
import { requireTaskId, STATE_DIRECTORY } from "../store";
import { isStale, PROPOSAL_KINDS, type Proposal, type ProposalKind, parseProposal } from "./proposal-schema";

export type ProposalListing = { proposals: Proposal[]; warnings: string[] };
export type TaskProposals = Partial<Record<ProposalKind, Proposal>>;

export const PROPOSAL_MAX_BYTES = 65_536;

const PROPOSALS_DIRECTORY = "proposals";
const LOCK_FILE = join("locks", "proposals.lock");
const LOCK_SUBJECT = "the proposals";
const EXTENSION = ".json";
const NOT_FOUND = "ENOENT";

export async function proposalsDirectory(root: string): Promise<string> {
  return commonGitPath(root, join(STATE_DIRECTORY, PROPOSALS_DIRECTORY));
}

export function proposalFile(task: string, kind: ProposalKind): string {
  return `${requireTaskId(task)}.${kind}${EXTENSION}`;
}

export function serialiseProposal(proposal: Proposal): string {
  return `${JSON.stringify(proposal, null, 2)}\n`;
}

export async function writeProposal(root: string, proposal: Proposal): Promise<string> {
  const directory = await proposalsDirectory(root);
  const path = join(directory, proposalFile(proposal.task, proposal.kind));
  const lock = await commonGitPath(root, join(STATE_DIRECTORY, LOCK_FILE));
  restrictDirectory(directory);
  withLock(lock, LOCK_SUBJECT, () => {
    writeFileAtomically(path, serialiseProposal(proposal), { mode: PRIVATE_FILE_MODE });
  });
  return path;
}

export async function withdrawProposals(root: string, task: string): Promise<ProposalKind[]> {
  const directory = await proposalsDirectory(root);
  const lock = await commonGitPath(root, join(STATE_DIRECTORY, LOCK_FILE));
  const paths = PROPOSAL_KINDS.map((kind) => [kind, join(directory, proposalFile(task, kind))] as const);
  if (!paths.some(([, path]) => existsSync(path))) return [];
  return withLock(lock, LOCK_SUBJECT, () =>
    paths.flatMap(([kind, path]) => {
      if (!existsSync(path)) return [];
      rmSync(path, { force: true });
      return [kind];
    }),
  );
}

export async function settleProposal(root: string, record: TaskRecord, kind: ProposalKind): Promise<string | null> {
  const name = proposalFile(record.id, kind);
  try {
    const path = join(await proposalsDirectory(root), name);
    if (!existsSync(path)) return null;
    const lock = await commonGitPath(root, join(STATE_DIRECTORY, LOCK_FILE));
    withLock(lock, LOCK_SUBJECT, () => {
      if (existsSync(path) && isStale(readProposal(path, name), record)) rmSync(path, { force: true });
    });
    return null;
  } catch (error) {
    return `The decision was recorded, but its proposal ${name} could not be removed: ${errorMessage(error)}`;
  }
}

export async function readProposals(root: string): Promise<ProposalListing> {
  const directory = await proposalsDirectory(root);
  const listing: ProposalListing = { proposals: [], warnings: [] };
  let names: string[];
  try {
    names = listNames(directory);
  } catch (error) {
    if (!isUnreadable(error)) throw error;
    return { proposals: [], warnings: [`Skipped the proposals in ${directory}: ${error.message}`] };
  }
  for (const name of names) {
    const path = join(directory, name);
    try {
      listing.proposals.push(readProposal(path, name));
    } catch (error) {
      if (!isUnreadable(error)) throw error;
      listing.warnings.push(`Skipped the proposal file ${path}: ${error.message}`);
    }
  }
  return listing;
}

export function proposalsOf(proposals: readonly Proposal[], task: string): TaskProposals {
  return Object.fromEntries(
    proposals.filter((proposal) => proposal.task === task).map((proposal) => [proposal.kind, proposal]),
  );
}

function isUnreadable(error: unknown): error is Error {
  if (error instanceof ValidationError || error instanceof SyntaxError) return true;
  return error instanceof Error && errorCode(error) !== undefined;
}

function readProposal(path: string, name: string): Proposal {
  const stats = lstatSync(path);
  if (!stats.isFile()) throw new ValidationError("it is not a regular file");
  if (stats.size > PROPOSAL_MAX_BYTES) throw new ValidationError(`it is larger than ${PROPOSAL_MAX_BYTES} bytes`);
  const proposal = parseProposal(JSON.parse(readFileSync(path, "utf8")));
  if (name !== proposalFile(proposal.task, proposal.kind)) {
    throw new ValidationError(`its name does not match its task "${proposal.task}" and kind ${proposal.kind}`);
  }
  return proposal;
}

function listNames(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((name) => name.endsWith(EXTENSION))
      .sort(compareStrings);
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return [];
    throw error;
  }
}

import { existsSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import type { AriConfig, Pack, TaskStatus } from "../../domain/types";
import { repositoryDirectory } from "../git-locations";
import { worktreeRoots } from "../repo";
import {
  ARI_DIRECTORY,
  listProjectPacks,
  readActive,
  readConfig,
  readRecord,
  readTask,
  type StoredTask,
  stateDirectory,
  taskIds,
} from "../store";
import { BASE_WORKTREE_PREFIX } from "../temporary";
import { needsTrust, type TrustStatus, trustedByEnvironment, trustStatus } from "../trust/status";
import type { TrustedCommand } from "../trust/subject";
import { commandFor, itemCode } from "./digest";
import {
  type Candidate,
  contractDrifted,
  type HeldTask,
  type InboxItem,
  isComplete,
  isReadFailure,
  type TaskCandidate,
  type TrustCandidate,
  taskCandidates,
  VIEW_VERSION,
} from "./items";
import { proposalsOf, readProposals } from "./proposals";
import { OCCUPYING_STATUSES } from "./state";

export type Inbox = { candidates: Candidate[]; command: string | null; warnings: string[] };
export type Holder = { held: HeldTask | null; warnings: string[] };

type Worktree = {
  root: string;
  config: AriConfig;
  projectPacks: Pack[];
  pointer: string | null;
  copies: StoredTask[];
  trust: TrustStatus | null;
};
type Holding = { worktree: Worktree; stored: StoredTask };
type HolderRule = (worktree: Worktree, stored: StoredTask) => boolean;
type ConfigNeed = { status: TrustStatus; worktrees: string[] };
type Survey = { held: HeldTask[]; warnings: string[]; worktrees: Worktree[] };

const UNTRUSTED_LINE = "no commands are trusted for this repository";
const CHANGED_LINE = "these commands differ from the ones trusted for this repository";
const KIND_ORDER: Record<InboxItem["kind"], number> = { answer: 2, config: 0, contract: 1, stage: 3 };

export async function collectInbox(root: string): Promise<Inbox> {
  const { held, warnings, worktrees } = await survey(root, []);
  const tasks: TaskCandidate[] = [];
  for (const task of held) tasks.push(...(await taskCandidates(task)));
  const candidates = [...trustCandidates(worktrees), ...tasks.sort(byTaskAndKind)];
  const codes = candidates.map((candidate) => recordingCodes(candidate, candidates));
  const every = codes.filter((own) => own !== null).flat();
  return {
    candidates: candidates.map((candidate, index) => withCommand(candidate, codes[index] ?? null)),
    command: every.length === 0 ? null : commandFor([...new Set(every)]),
    warnings,
  };
}

export async function findHolding(root: string, id: string): Promise<Holder> {
  const { held, warnings } = await survey(root, [id]);
  return { held: held.find((task) => task.stored.task.contract.id === id) ?? null, warnings };
}

async function survey(root: string, wanted: readonly string[]): Promise<Survey> {
  const warnings: string[] = [];
  const worktrees: Worktree[] = [];
  const repository = repositoryDirectory(root);
  for (const path of await worktreeRoots(root)) {
    if (basename(path).startsWith(BASE_WORKTREE_PREFIX) || repositoryDirectory(path) !== repository) continue;
    const worktree = await loadWorktree(path, warnings);
    if (worktree !== null) worktrees.push(worktree);
  }
  const listing = await readProposals(root);
  warnings.push(...listing.warnings);
  const proposed = new Set([...wanted, ...listing.proposals.map((proposal) => proposal.task)]);
  const held = holdings(worktrees, proposed, warnings).map(({ stored, worktree }) => ({
    config: worktree.config,
    holder: realPath(worktree.root),
    projectPacks: worktree.projectPacks,
    proposals: proposalsOf(listing.proposals, stored.task.contract.id),
    root: worktree.root,
    stored,
  }));
  return { held, warnings, worktrees };
}

async function loadWorktree(root: string, warnings: string[]): Promise<Worktree | null> {
  if (!existsSync(join(root, ARI_DIRECTORY))) return null;
  try {
    const config = readConfig(root);
    const projectPacks = listProjectPacks(root);
    const trust = trustedByEnvironment() ? null : trustStatus(root, config);
    const copies = readCopies(root, config, warnings);
    const pointer = readPointer(root, await stateDirectory(root), warnings);
    return { config, copies, pointer, projectPacks, root, trust };
  } catch (error) {
    if (!isReadFailure(error)) throw error;
    warnings.push(`Skipped the worktree at ${root}: ${error.message}`);
    return null;
  }
}

function readCopies(root: string, config: AriConfig, warnings: string[]): StoredTask[] {
  return taskIds(root).flatMap((id) => {
    try {
      return [readTask(root, id, config)];
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      if (holdingStatus(recordStatus(root, id)))
        warnings.push(`Task "${id}" in ${root} cannot be listed: ${error.message}`);
      return [];
    }
  });
}

function recordStatus(root: string, id: string): TaskStatus | null {
  try {
    return readRecord(root, id).status;
  } catch (error) {
    if (isReadFailure(error)) return null;
    throw error;
  }
}

function holdingStatus(status: TaskStatus | null): boolean {
  return status !== null && OCCUPYING_STATUSES.has(status);
}

function readPointer(root: string, state: string, warnings: string[]): string | null {
  try {
    return readActive(state)?.task ?? null;
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    warnings.push(`The active task pointer of the worktree at ${root} cannot be read: ${error.message}`);
    return null;
  }
}

function holdings(worktrees: readonly Worktree[], proposed: ReadonlySet<string>, warnings: string[]): Holding[] {
  const held = new Map<string, Holding | null>();
  for (const worktree of worktrees) {
    const id = worktree.pointer;
    if (id === null || held.has(id)) continue;
    const stored = worktree.copies.find((copy) => copy.task.contract.id === id);
    if (stored !== undefined) {
      if (occupying(stored)) held.set(id, { stored, worktree });
      continue;
    }
    const status = recordStatus(worktree.root, id);
    if (status !== null && !OCCUPYING_STATUSES.has(status)) continue;
    held.set(id, null);
    if (status === null)
      warnings.push(`Task "${id}" is held by the worktree at ${worktree.root}, where it cannot be read`);
  }
  const take = (rule: HolderRule): void => {
    for (const worktree of worktrees) {
      for (const stored of worktree.copies) {
        const id = stored.task.contract.id;
        if (!held.has(id) && rule(worktree, stored)) held.set(id, { stored, worktree });
      }
    }
  };
  take((_, stored) => occupying(stored));
  take((_, stored) => stored.task.record.status === "done" && contractDrifted(stored));
  take((_, stored) => proposed.has(stored.task.contract.id));
  return [...held.values()].flatMap((holding) => (holding === null ? [] : [holding]));
}

function occupying(stored: StoredTask): boolean {
  return OCCUPYING_STATUSES.has(stored.task.record.status);
}

function recordingCodes(candidate: Candidate, candidates: readonly Candidate[]): string[] | null {
  const { item } = candidate;
  if (!isComplete(item) || item.code === null) return null;
  if (candidate.subject === "trust" || !candidate.afterContract) return [item.code];
  const contract = candidates.find(
    ({ item: other }) => other.kind === "contract" && other.task === item.task && other.worktree === item.worktree,
  )?.item;
  if (contract === undefined || !isComplete(contract) || contract.code === null) return null;
  return [contract.code, item.code];
}

function withCommand<T extends Candidate>(candidate: T, codes: string[] | null): T {
  const command = codes === null ? null : commandFor(codes);
  return { ...candidate, item: { ...candidate.item, command } };
}

function trustCandidates(worktrees: readonly Worktree[]): TrustCandidate[] {
  const needs = new Map<string, ConfigNeed>();
  for (const { root, trust } of worktrees) {
    if (trust === null || !needsTrust(trust)) continue;
    const need = needs.get(trust.sha256) ?? { status: trust, worktrees: [] };
    need.worktrees.push(root);
    needs.set(trust.sha256, need);
  }
  return [...needs.entries()]
    .sort(([left], [right]) => compareStrings(left, right))
    .map(([sha256, { status, worktrees: using }]) => ({
      item: {
        acceptable: true,
        code: itemCode({ configSha256: sha256, kind: "config", v: VIEW_VERSION }),
        command: null,
        kind: "config",
        lines: [trustLine(status), ...status.commands.flatMap(commandLines), `used in ${using.join(", ")}`],
        needs: null,
        proposal: null,
        reason: null,
        source: "state",
        stage: null,
        task: null,
        worktree: using[0] ?? "",
      },
      status,
      subject: "trust",
      worktrees: using,
    }));
}

export function trustLine({ state }: TrustStatus): string {
  return state === "changed" ? CHANGED_LINE : UNTRUSTED_LINE;
}

export function commandLines({ command, environment, model, source }: TrustedCommand): string[] {
  return [
    `${source}: ${command}`,
    ...(model === undefined ? [] : [`  model: ${model}`]),
    ...(environment === null ? [] : [`  environment: ${environment}`]),
  ];
}

function byTaskAndKind({ item: left }: Candidate, { item: right }: Candidate): number {
  return compareStrings(left.task ?? "", right.task ?? "") || KIND_ORDER[left.kind] - KIND_ORDER[right.kind];
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

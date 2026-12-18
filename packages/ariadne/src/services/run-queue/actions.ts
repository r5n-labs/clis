import { Exit } from "@r5n/cli-core";
import { acceptCommand, answerCommand } from "../../domain/commands";
import { readConfig } from "../store";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import type { Lease, LeaseState, PersonAction } from "./lease-schema";
import { isFileError } from "./task-view";

export type WaitsFor = "approval" | "contract" | "config";
export type Held = { paths: readonly string[] | null; locked: boolean };

export const SKIPPED_RUNS_BEFORE_BLOCK = 2;

const LISTED_PATHS = 10;
const RUN_AGAIN = "then run 'ari run --all' again";

export function personAction(
  lease: Pick<Lease, "task" | "worktree">,
  state: LeaseState,
  waitsFor: WaitsFor,
): PersonAction | null {
  const cwd = lease.worktree;
  const action = (command: string): PersonAction => ({ command, cwd });
  if (state === "blocked") return action(answerCommand(lease.task, '"<answer>"'));
  if (state !== "waiting") return null;
  if (waitsFor === "config") return action("ari approve --config");
  if (waitsFor === "contract") return action(acceptCommand(lease.task).replace("<text>", '"<text>"'));
  return action(`ari approve ${lease.task}`);
}

export function trustReady(worktree: string): boolean {
  if (trustedByEnvironment()) return true;
  try {
    return !needsTrust(trustStatus(worktree, readConfig(worktree)));
  } catch (error) {
    if (error instanceof Exit || isFileError(error)) return false;
    throw error;
  }
}

export function contractReason(id: string): string {
  return `The contract or gates of ${id} changed after they were frozen`;
}

export function untrustedReason(branch: string, worktree: string): string {
  return `the configuration on ${branch} runs commands that nobody trusted for ${worktree}`;
}

export function skippedReason(cause: string, worktree: string): string {
  return `${cause}; fix it in ${worktree}, and the next 'ari run --all' resumes the task`;
}

export function skippedQuestion(id: string, runs: number, cause: string, worktree: string): string {
  return `Task "${id}" was skipped in ${runs} runs in a row (${cause}). Fix the cause in ${worktree} and answer, and 'ari run --all' tries it again.`;
}

export function blockedKeptReason(cause: string, lease: Pick<Lease, "task" | "worktree">): string {
  const answer = answerCommand(lease.task, '"<answer>"');
  return `${cause}; fix it in ${lease.worktree}, then answer there with '${answer}', and the next 'ari run --all' resumes the task`;
}

export function recoveryReason(lease: Pick<Lease, "state" | "task" | "worktree">, cause: string): string {
  return lease.state === "blocked" ? blockedKeptReason(cause, lease) : skippedReason(cause, lease.worktree);
}

export function resetReason(lease: Pick<Lease, "task" | "branch" | "worktree">, paths: readonly string[]): string {
  return `the record of task "${lease.task}" in ${lease.worktree} reads ready although the task started there, and the worktree holds changes in ${listed(paths)}; to keep that work, commit it on ${lease.branch} there, and the next 'ari run --all' starts the task again on that commit`;
}

export function keptReason(refusal: string, held: Held, worktree: string, root: string): string {
  const removal = held.locked
    ? `'git worktree unlock ${worktree}' and then 'git worktree remove --force ${worktree}'`
    : `'git worktree remove --force ${worktree}'`;
  const command = `remove the worktree with ${removal} in ${root}, ${RUN_AGAIN}`;
  if (held.paths === null) return `${refusal}; ari could not list its changes; keep what you need, then ${command}`;
  if (held.paths.length === 0) return `${refusal}; ${command}`;
  return `${refusal}; it holds changes in ${listed(held.paths)}; keep what you need, then ${command}`;
}

function listed(paths: readonly string[]): string {
  const shown = paths.slice(0, LISTED_PATHS).join(", ");
  const more = paths.length - LISTED_PATHS;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

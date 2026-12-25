import { Exit } from "@r5n/cli-core";
import { acceptCommand, answerCommand } from "../../domain/commands";
import { readConfig } from "../store";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import type { Lease, LeaseState, PersonAction } from "./lease-schema";
import { isFileError } from "./task-view";

export type WaitsFor = "approval" | "contract" | "config";
export type Held = { paths: readonly string[] | null; locked: boolean };
export type Listed = { path: string; locked: boolean; modules: string | null };

export const SKIPPED_RUNS_BEFORE_BLOCK = 2;
export const INTERRUPTED_RUNS_BEFORE_BLOCK = 3;
export const DRIVER_ENDED_CAUSE = "the process that drove the task ended before it recorded an outcome";
export const DRIVER_STOPPED_CAUSE =
  "a signal that ari handles stopped the process that drove the task before it recorded an outcome";

const LISTED_PATHS = 10;
const RUN_AGAIN = "then run 'ari run --all' again";
const REMOUNT = "the location is on a volume that is not mounted, mount it again";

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
  return `the configuration on ${branch} runs commands that nobody trusted for this repository; trust them in ${worktree}`;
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
  const command = `remove the worktree with ${registrationCommand(worktree, held.locked, true)} in ${root}, ${RUN_AGAIN}`;
  if (held.paths === null) return `${refusal}; ari could not list its changes; keep what you need, then ${command}`;
  if (held.paths.length === 0) return `${refusal}; ${command}`;
  return `${refusal}; it holds changes in ${listed(held.paths)}; keep what you need, then ${command}`;
}

export function registrationCommand(worktree: string, locked: boolean, force = false): string {
  const remove = `'git worktree remove ${force ? "--force " : ""}${worktree}'`;
  return locked ? `'git worktree unlock ${worktree}' and then ${remove}` : remove;
}

export function missingLocationReason(location: string, registration: Listed, root: string): string {
  const removal = `remove the registration with ${registrationCommand(registration.path, registration.locked)} in ${root}, ${RUN_AGAIN}`;
  return `the worktree location ${location} is missing, so ari keeps the registration of ${registration.path}; if ${REMOUNT}; if it was deleted, or you no longer need the work in it, ${afterModules([registration], removal)}`;
}

export function registrationReason(refusal: string, worktree: string, locked: boolean, root: string): string {
  return `${refusal}; remove the registration with ${registrationCommand(worktree, locked)} in ${root}, ${RUN_AGAIN}`;
}

export function modulesInspection(modules: string): string {
  return `git --git-dir=${modules}/<name> --work-tree=. log --oneline HEAD --not --remotes`;
}

export function leftModulesReason(worktree: string, modules: string, locked: boolean, root: string): string {
  return `the worktree directory ${worktree} is gone, but git keeps the submodules that were initialised there in ${modules}, which may hold commits that exist nowhere else; check each with '${modulesInspection(modules)}', keep what you need, then remove the registration with ${registrationCommand(worktree, locked)} in ${root}, ${RUN_AGAIN}`;
}

export function hiddenLocationMessage(location: string, worktrees: readonly string[]): string {
  const named = worktrees.length === 1 ? "the worktree" : "the worktrees";
  return `the worktree location ${location} is missing while git still lists ${named} ${worktrees.join(", ")} in it`;
}

export function hiddenLocationHint(registrations: readonly Listed[], root: string): string {
  const each = registrations.length === 1 ? "the registration" : "each registration";
  const commands = registrations.map((entry) => registrationCommand(entry.path, entry.locked)).join(", ");
  return `If ${REMOUNT}; if it was deleted, ${afterModules(registrations, `remove ${each} with ${commands} in ${root}, ${RUN_AGAIN}`)}`;
}

function afterModules(registrations: readonly Listed[], removal: string): string {
  const warnings = registrations.flatMap(({ modules, path }) =>
    modules === null ? [] : [modulesWarning(path, modules)],
  );
  return warnings.length === 0 ? removal : `${warnings.join("; ")}, keep what you need, then ${removal}`;
}

function modulesWarning(worktree: string, modules: string): string {
  return `note that removing the registration of ${worktree} also deletes ${modules}, where git keeps the submodules that were initialised there, which may hold commits that exist nowhere else; check each with '${modulesInspection(modules)}'`;
}

export function submoduleRefusal(refusal: string, worktree: string, locked: boolean): string {
  const inspect = `git -C ${worktree} submodule foreach 'git status --short; git log --oneline HEAD --not --remotes'`;
  const cause = locked
    ? `${refusal}; its submodules were initialised too`
    : `git keeps a worktree whose submodules were initialised (${refusal})`;
  return `${cause}; check their state and the commits that exist only there with "${inspect}"`;
}

function listed(paths: readonly string[]): string {
  const shown = paths.slice(0, LISTED_PATHS).join(", ");
  const more = paths.length - LISTED_PATHS;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

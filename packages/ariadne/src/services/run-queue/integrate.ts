import { Exit } from "@r5n/cli-core";
import { isAriStatePath } from "../ari-paths";
import { FATAL, MOVED_SUBMODULES } from "../repo";
import { CONFIG_PATH, readRecord } from "../store";
import { removeTrustRecord } from "../trust/record";
import {
  type CoverageRefusal,
  GIT_TOO_OLD,
  isCoverageRefusal,
  OCTOPUS_MERGE,
  REF_CONFIG_INVALID,
  rangePolicy,
  shortCommit,
  type VerifyReport,
  verify,
} from "../verify";
import { REMERGE_GIT } from "../verify/commit-paths";
import { branchRef, checkedOutIn, moveBranch, movedBranch, unusable } from "./branch";
import { ancestor, lastLines, reasonOf, revision, runLimited, taskGit } from "./git";
import type { Lease, LeaseStep } from "./lease-schema";
import type { RunPaths } from "./paths";
import { committedStatus, inTaskWorktree, readInTaskWorktree } from "./task-view";
import { changedPaths, deleteTaskBranch, removeWorktree, taskBranch, type WorktreeContext } from "./worktree";

export type Integration = WorktreeContext & {
  paths: RunPaths;
  run: string;
  known: { tip: string };
  mark: (id: string, fields: Partial<Pick<Lease, "step" | "fork">>) => void;
};
export type TaskRef = { id: string; worktree: string; fork: string; title: string; pack: string; reverify: boolean };
export type StepFailure = { failed: true; step: LeaseStep; reason: string; ends: Exit | null; retry: boolean };
export type Committed = { failed: false; commit: string };
export type Integrated = { failed: false; tip: string; commit: string; fork: string; changed: boolean };
export type Cleanup = { kept: string | null };

type Combined = { report: VerifyReport; requireTask: boolean };
type Refused = { refusal: CoverageRefusal; message: string };

const SUCCESS = 0;
const CONFLICT = 1;
const NUL = "\0";
const DONE = "done";
const ARI_PREFIX = ".ari/";
const TREE_DIFF = ["diff", "--name-only", "--no-renames", MOVED_SUBMODULES, "-z"];
const REFUSAL_REMEDIES: Record<CoverageRefusal, (context: Integration, task: TaskRef) => string> = {
  [GIT_TOO_OLD]: () => `Install git ${REMERGE_GIT} or later`,
  [OCTOPUS_MERGE]: (_context, task) =>
    `Merge the branches one at a time on ${taskBranch(task.id)} in ${task.worktree} instead`,
  [REF_CONFIG_INVALID]: (context, task) =>
    `Fix ${CONFIG_PATH} on ${context.branch} itself, because no commit on ${taskBranch(task.id)} changes the configuration at the tip of ${context.branch}`,
};

export async function commitTask(context: Integration, task: TaskRef): Promise<Committed | StepFailure> {
  const away = await leftBranch(task, context.branch);
  if (away !== null) return away;
  const head = await revisionOrFail(task.worktree, "HEAD");
  const committed = (await committedStatus(task.worktree, head, task.id)) === DONE;
  if (committed && (await changedPaths(task.worktree)).length === 0) return { commit: head, failed: false };
  try {
    await taskGit(task.worktree, ["add", "--all"]);
  } catch (error) {
    return failure("commit", (error as Error).message);
  }
  const body = `Ariadne task ${task.id} (${task.pack}), run ${context.run}.`;
  const argv = ["git", "commit", "--quiet", "-m", task.title, "-m", body];
  const ran = await runLimited(task.worktree, argv, context.config.checkTimeoutSeconds);
  if (ran.timedOut || ran.exitCode !== SUCCESS) {
    const cause = ran.timedOut ? `did not finish within ${context.config.checkTimeoutSeconds} seconds` : "failed";
    return failure(
      "commit",
      `git commit ${cause}: ${ran.tail || "no output"}; fix it in ${task.worktree}, then run 'ari run --all' again`,
    );
  }
  return { commit: await revisionOrFail(task.worktree, "HEAD"), failed: false };
}

function verifyFailures(report: VerifyReport): string[] {
  const failing = report.tasks.filter((entry) => !entry.ok);
  return [
    ...failing.flatMap((entry) => [
      ...entry.problems,
      ...entry.gates
        .filter((gate) => !gate.ok)
        .flatMap((gate) => gate.details.map((detail) => `${gate.gate}: ${detail}`)),
    ]),
    ...report.uncovered.map(({ commit, path }) => `uncovered: ${shortCommit(commit)} ${path}`),
  ];
}

async function verifyAgain(
  context: Integration,
  task: TaskRef,
  old: string,
  head: string,
): Promise<StepFailure | null> {
  const combined = await combinedReport(task, old);
  if ("refusal" in combined) {
    const remedy = REFUSAL_REMEDIES[combined.refusal](context, task);
    return failure(
      "verify",
      `verify cannot judge the combined tree of ${context.branch}: ${combined.message}; ${remedy}; reproduce it with 'ari verify --base ${old}' in ${task.worktree}, then run 'ari run --all' again`,
    );
  }
  const { report, requireTask } = combined;
  if (report.failed.length === 0 && report.uncovered.length === 0) return null;
  const fix = requireTask
    ? `fix it there and fold the fix into the task's own commit, because requireTask counts a later commit as uncovered: stage it, then run 'git reset --soft ${old}' and 'git commit -C ${head}' there`
    : "fix it there and commit";
  return failure(
    "verify",
    `the checks failed again on the combined tree of ${context.branch}: ${verifyFailures(report).join("; ")}; reproduce it with 'ari verify --base ${old}' in ${task.worktree}, ${fix}, then run 'ari run --all' again; if they pass when you reproduce them, retry with 'git commit --amend --no-edit' in ${task.worktree}`,
  );
}

async function combinedReport(task: TaskRef, old: string): Promise<Combined | Refused> {
  try {
    return await inTaskWorktree(task.worktree, task.id, `verifying task "${task.id}"`, async () => {
      const report = await verify(task.worktree, { kind: "base", ref: old });
      const policy = await rangePolicy(task.worktree, [old], { command: `ari verify --base ${old}`, ref: null });
      return { report, requireTask: policy.requireTask };
    });
  } catch (error) {
    if (error instanceof Exit && isCoverageRefusal(error._tag)) return { message: error.message, refusal: error._tag };
    throw error;
  }
}

export async function integrateTask(context: Integration, task: TaskRef): Promise<Integrated | StepFailure> {
  const away = await leftBranch(task, context.branch);
  if (away !== null) return away;
  const old = await revisionOrFail(context.root, branchRef(context.branch));
  if (old !== context.known.tip) {
    const moved = movedBranch(context.paths, context.branch, old, context.known.tip);
    return { ...failure("swap", reasonOf(moved)), ends: moved };
  }
  const head = await revisionOrFail(task.worktree, "HEAD");
  const placed = await placeOnTip(context, task, old, head);
  if ("failed" in placed) return placed;
  const record = readInTaskWorktree(task.worktree, task.id, `reading the record of task "${task.id}"`, () =>
    readRecord(task.worktree, task.id),
  );
  const tree = record.evidence.at(-1)?.treeHash ?? null;
  const moved = task.reverify || placed.rebased || record.base !== old;
  if (moved || (await treeDiffers(task.worktree, tree))) {
    const failed = await verifyAgain(context, task, old, placed.head);
    if (failed !== null) return failed;
  }
  const holder = await checkedOutIn(context.root, context.branch);
  if (holder !== null) {
    const busy = unusable(
      `${context.branch} is checked out in the worktree at ${holder}; ari moves it only while no worktree has it`,
      "Check out another branch there, then run 'ari run --all' again",
    );
    return { ...failure("swap", reasonOf(busy)), ends: busy };
  }
  const now = await revisionOrFail(context.root, branchRef(context.branch));
  if (now !== context.known.tip) {
    const moved = movedBranch(context.paths, context.branch, now, context.known.tip);
    return { ...failure("swap", reasonOf(moved)), ends: moved };
  }
  try {
    await moveBranch(context.paths, context.root, context.branch, old, placed.head);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { ...failure("swap", reasonOf(error)), ends: error };
  }
  context.known.tip = placed.head;
  const changed = await changedOutsideAri(task.worktree, old, placed.head);
  return { changed, commit: placed.head, failed: false, fork: old, tip: placed.head };
}

export async function cleanUp(context: Integration, id: string, worktree: string): Promise<Cleanup> {
  try {
    const removal = await removeWorktree(context.root, worktree);
    if (!removal.removed) return { kept: removal.reason };
    await deleteTaskBranch(context, id);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { kept: reasonOf(error) };
  }
  removeTrustRecord(worktree);
  return { kept: null };
}

export async function changedOutsideAri(cwd: string, from: string, to: string): Promise<boolean> {
  const diff = await taskGit(cwd, [...TREE_DIFF, from, to, "--"]);
  return diff.stdout.split(NUL).some((path) => path.length > 0 && !path.startsWith(ARI_PREFIX));
}

async function placeOnTip(
  context: Integration,
  task: TaskRef,
  old: string,
  head: string,
): Promise<{ head: string; rebased: boolean } | StepFailure> {
  if (await ancestor(task.worktree, old, head)) {
    context.mark(task.id, { fork: old });
    return { head, rebased: false };
  }
  const branch = context.branch;
  if (!(await ancestor(task.worktree, task.fork, head))) {
    return failure(
      "rebase",
      `${taskBranch(task.id)} holds neither ${task.fork} nor ${branch}; rebase it onto ${branch} by hand with 'git rebase ${branch}' in ${task.worktree}, then run 'ari run --all' again`,
    );
  }
  context.mark(task.id, { step: "rebase" });
  const rebase = await taskGit(
    task.worktree,
    ["rebase", "--quiet", "--onto", old, task.fork],
    [SUCCESS, CONFLICT, FATAL],
  );
  if (rebase.exitCode === SUCCESS) {
    context.mark(task.id, { fork: old, step: "verify" });
    return { head: await revisionOrFail(task.worktree, "HEAD"), rebased: true };
  }
  const unmerged = await taskGit(task.worktree, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  const paths = unmerged.stdout.split(NUL).filter((path) => path.length > 0);
  await taskGit(task.worktree, ["rebase", "--abort"], [SUCCESS, CONFLICT, FATAL]);
  const command = `git rebase --onto ${branch} ${task.fork}`;
  return failure(
    "conflict",
    `rebase onto ${branch} conflicts in ${paths.join(", ") || lastLines(rebase.stderr, 1)}; resolve it in ${task.worktree} with '${command}', then run 'ari run --all' again`,
  );
}

async function treeDiffers(worktree: string, tree: string | null): Promise<boolean> {
  if (tree === null) return true;
  const exists = await taskGit(worktree, ["cat-file", "-e", `${tree}^{tree}`], [SUCCESS, CONFLICT, FATAL]);
  if (exists.exitCode !== SUCCESS) return true;
  const diff = await taskGit(worktree, [...TREE_DIFF, tree, "HEAD^{tree}", "--"]);
  return diff.stdout.split(NUL).some((path) => path.length > 0 && !isAriStatePath(path, []));
}

async function leftBranch(task: TaskRef, integrationBranch: string): Promise<StepFailure | null> {
  const branch = taskBranch(task.id);
  const symbolic = await taskGit(task.worktree, ["symbolic-ref", "-q", "HEAD"], [SUCCESS, CONFLICT, FATAL]);
  if (symbolic.stdout.trim() !== `refs/heads/${branch}`) {
    return failure(
      "commit",
      `the worktree left ${branch}; check it out there again with 'git switch ${branch}' in ${task.worktree}, then run 'ari run --all' again`,
    );
  }
  const head = await revisionOrFail(task.worktree, "HEAD");
  if (await ancestor(task.worktree, task.fork, head)) return null;
  return failure(
    "commit",
    `${branch} no longer holds ${task.fork}; compare them with 'git log ${task.fork}..${branch}' in ${task.worktree} and rebase it onto ${integrationBranch}, then run 'ari run --all' again`,
  );
}

async function revisionOrFail(cwd: string, ref: string): Promise<string> {
  const found = await revision(cwd, ref);
  if (found === null) throw new Exit(`${ref} names no commit in ${cwd}`, "Check the repository there");
  return found;
}

function failure(step: LeaseStep, reason: string): StepFailure {
  return { ends: null, failed: true, reason, retry: false, step };
}

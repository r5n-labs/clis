import { Exit } from "@r5n/cli-core";
import { FATAL } from "../repo";
import { readRecord } from "../store";
import { statusAt } from "../task-history";
import { removeTrustRecord } from "../trust/record";
import { verify } from "../verify";
import { branchRef, checkedOutIn, moveBranch, movedBranch, unusable } from "./branch";
import { ancestor, git, lastLines, revision, runLimited, taskGit } from "./git";
import type { LeaseStep, PersonAction } from "./lease-schema";
import type { RunPaths } from "./paths";
import { changedPaths, deleteTaskBranch, removeWorktree, taskBranch, type WorktreeContext } from "./worktree";

export type Integration = WorktreeContext & {
  paths: RunPaths;
  run: string;
  known: { tip: string };
  mark: (id: string, step: LeaseStep) => void;
};
export type TaskRef = { id: string; worktree: string; fork: string; title: string; pack: string };
export type StepFailure = {
  failed: true;
  step: LeaseStep;
  reason: string;
  action: PersonAction | null;
  ends: Exit | null;
};
export type Committed = { failed: false; commit: string };
export type Integrated = { failed: false; tip: string; commit: string; fork: string; changed: boolean };
export type Cleanup = { kept: string | null };

const SUCCESS = 0;
const CONFLICT = 1;
const NUL = "\0";
const DONE = "done";
const ARI_PREFIX = ".ari/";

export async function commitTask(context: Integration, task: TaskRef): Promise<Committed | StepFailure> {
  const away = await leftBranch(task);
  if (away !== null) return away;
  const head = await revisionOrFail(task.worktree, "HEAD");
  const committed = (await statusAt(task.worktree, head, task.id)) === DONE;
  if (committed && (await changedPaths(task.worktree)).length === 0) return { commit: head, failed: false };
  try {
    await taskGit(task.worktree, ["add", "--all"]);
  } catch (error) {
    return failure("commit", (error as Error).message, null);
  }
  const body = `Ariadne task ${task.id} (${task.pack}), run ${context.run}.`;
  const argv = ["git", "commit", "--quiet", "-m", task.title, "-m", body];
  const ran = await runLimited(task.worktree, argv, context.config.checkTimeoutSeconds);
  if (ran.timedOut || ran.exitCode !== SUCCESS) {
    const cause = ran.timedOut ? `did not finish within ${context.config.checkTimeoutSeconds} seconds` : "failed";
    return failure("commit", `git commit ${cause}: ${ran.tail || "no output"}`, {
      command: "git commit",
      cwd: task.worktree,
    });
  }
  return { commit: await revisionOrFail(task.worktree, "HEAD"), failed: false };
}

export async function integrateTask(context: Integration, task: TaskRef): Promise<Integrated | StepFailure> {
  const away = await leftBranch(task);
  if (away !== null) return away;
  const old = await revisionOrFail(context.root, branchRef(context.branch));
  if (old !== context.known.tip) {
    const moved = movedBranch(context.paths, context.branch, old, context.known.tip);
    return { ...failure("swap", reasonOf(moved), null), ends: moved };
  }
  const head = await revisionOrFail(task.worktree, "HEAD");
  const placed = await placeOnTip(context, task, old, head);
  if ("failed" in placed) return placed;
  const record = readRecord(task.worktree, task.id);
  const tree = record.evidence.at(-1)?.treeHash ?? null;
  if (placed.rebased || (await treeDiffers(task.worktree, tree))) {
    const report = await verify(task.worktree, { kind: "base", ref: old });
    const failing = report.tasks.filter((entry) => !entry.ok);
    if (failing.length > 0) {
      const details = failing.flatMap((entry) => [
        ...entry.problems,
        ...entry.gates
          .filter((gate) => !gate.ok)
          .flatMap((gate) => gate.details.map((detail) => `${gate.gate}: ${detail}`)),
      ]);
      return failure(
        "verify",
        `the checks failed again on the combined tree of ${context.branch}: ${details.join("; ")}; fix it in ${task.worktree} and commit, then run 'ari run --all' again`,
        { command: `ari verify --base ${old}`, cwd: task.worktree },
      );
    }
  }
  const holder = await checkedOutIn(context.root, context.branch);
  if (holder !== null) {
    const busy = unusable(
      `${context.branch} is checked out in the worktree at ${holder}; ari moves it only while no worktree has it`,
      "Check out another branch there, then run 'ari run --all' again",
    );
    return { ...failure("swap", reasonOf(busy), null), ends: busy };
  }
  const now = await revisionOrFail(context.root, branchRef(context.branch));
  if (now !== context.known.tip) {
    const moved = movedBranch(context.paths, context.branch, now, context.known.tip);
    return { ...failure("swap", reasonOf(moved), null), ends: moved };
  }
  try {
    await moveBranch(context.paths, context.root, context.branch, old, placed.head);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { ...failure("swap", reasonOf(error), null), ends: error };
  }
  context.known.tip = placed.head;
  const changed = await changedOutsideAri(task.worktree, old, placed.head);
  return { changed, commit: placed.head, failed: false, fork: old, tip: placed.head };
}

export async function cleanUp(context: Integration, id: string, worktree: string): Promise<Cleanup> {
  const removal = await removeWorktree(context.root, worktree);
  if (!removal.removed) return { kept: removal.reason ?? "git worktree remove refused" };
  await deleteTaskBranch(context, id);
  removeTrustRecord(worktree);
  return { kept: null };
}

export async function changedOutsideAri(cwd: string, from: string, to: string): Promise<boolean> {
  const diff = await git(cwd, ["diff", "--name-only", "--no-renames", "-z", from, to, "--"]);
  return diff.stdout.split(NUL).some((path) => path.length > 0 && !path.startsWith(ARI_PREFIX));
}

async function placeOnTip(
  context: Integration,
  task: TaskRef,
  old: string,
  head: string,
): Promise<{ head: string; rebased: boolean } | StepFailure> {
  if (await ancestor(task.worktree, old, head)) return { head, rebased: false };
  const branch = context.branch;
  if (!(await ancestor(task.worktree, task.fork, head))) {
    return failure(
      "rebase",
      `${taskBranch(task.id)} holds neither ${task.fork} nor ${branch}; rebase it onto ${branch} by hand`,
      { command: `git rebase ${branch}`, cwd: task.worktree },
    );
  }
  context.mark(task.id, "rebase");
  const rebase = await git(task.worktree, ["rebase", "--quiet", "--onto", old, task.fork], [SUCCESS, CONFLICT, FATAL]);
  if (rebase.exitCode === SUCCESS) return { head: await revisionOrFail(task.worktree, "HEAD"), rebased: true };
  const unmerged = await git(task.worktree, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  const paths = unmerged.stdout.split(NUL).filter((path) => path.length > 0);
  await git(task.worktree, ["rebase", "--abort"], [SUCCESS, CONFLICT, FATAL]);
  const command = `git rebase --onto ${branch} ${task.fork}`;
  return failure(
    "conflict",
    `rebase onto ${branch} conflicts in ${paths.join(", ") || lastLines(rebase.stderr, 1)}; resolve it in ${task.worktree} with '${command}', then run 'ari run --all' again`,
    { command, cwd: task.worktree },
  );
}

async function treeDiffers(worktree: string, tree: string | null): Promise<boolean> {
  if (tree === null) return true;
  const exists = await git(worktree, ["cat-file", "-e", `${tree}^{tree}`], [SUCCESS, CONFLICT, FATAL]);
  if (exists.exitCode !== SUCCESS) return true;
  const diff = await git(worktree, ["diff", "--name-only", "--no-renames", "-z", tree, "HEAD^{tree}", "--"]);
  return diff.stdout.split(NUL).some((path) => path.length > 0 && !path.startsWith(ARI_PREFIX));
}

async function leftBranch(task: TaskRef): Promise<StepFailure | null> {
  const branch = taskBranch(task.id);
  const symbolic = await git(task.worktree, ["symbolic-ref", "-q", "HEAD"], [SUCCESS, CONFLICT, FATAL]);
  if (symbolic.stdout.trim() !== `refs/heads/${branch}`) {
    return failure("commit", `the worktree left ${branch}; check it out there again`, {
      command: `git switch ${branch}`,
      cwd: task.worktree,
    });
  }
  const head = await revisionOrFail(task.worktree, "HEAD");
  if (await ancestor(task.worktree, task.fork, head)) return null;
  return failure("commit", `${branch} no longer holds ${task.fork}`, {
    command: `git log ${task.fork}..${branch}`,
    cwd: task.worktree,
  });
}

async function revisionOrFail(cwd: string, ref: string): Promise<string> {
  const found = await revision(cwd, ref);
  if (found === null) throw new Exit(`${ref} names no commit in ${cwd}`, "Check the repository there");
  return found;
}

function failure(step: LeaseStep, reason: string, action: PersonAction | null): StepFailure {
  return { action, ends: null, failed: true, reason, step };
}

function reasonOf(error: Exit): string {
  return error.hint === undefined ? error.message : `${error.message}; ${error.hint}`;
}

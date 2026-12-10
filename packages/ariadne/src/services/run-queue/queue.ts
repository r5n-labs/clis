import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { contractProblems } from "../../domain/contract";
import { startableTasks } from "../../domain/next";
import { isWaiting } from "../../domain/outcomes";
import { availablePacks } from "../../domain/packs";
import type { AriConfig, Task } from "../../domain/types";
import { selectAgent } from "../agent-process";
import { onInterrupt } from "../interrupts";
import { nextTimestampId } from "../ledger-files";
import { currentProcess, ownerAlive, stopProvenGroup } from "../process-identity";
import { SUCCESS, worktreeRoots } from "../repo";
import { pruneRunFiles } from "../run-ledger/retention";
import { interruptedLog, NO_TOTALS } from "../run-ledger/totals";
import { plannedRoutes } from "../run-loop";
import { listTasks, readActive, readConfig, stateDirectory } from "../store";
import { requireTrustedConfig } from "../trust/guard";
import { frozenInputsChanged, showTask } from "../workflow";
import { applyStartRule, branchRef, movedBranch, requireUsableBranch, unusable } from "./branch";
import {
  cleanUpIntegrated,
  driveLease,
  entryOf,
  type Queue,
  type QueueOptions,
  record,
  saveReport,
  stageOf,
  startNew,
  trustReady,
} from "./drive";
import { git, reasonOf, revision } from "./git";
import { drivenElsewhere } from "./hooks";
import { listLeases, readLease, updateLease } from "./lease";
import type { Lease } from "./lease-schema";
import { ensureExcluded, insideLocation, requireUsableLocation, resolveLocation } from "./location";
import { refuseLiveLock, releaseRunLock, takeRunLock } from "./lock";
import { canonical, type RunPaths, reportPath, runPaths } from "./paths";
import { keep, type Mark, recoverLease } from "./recovery";
import { pruneReports } from "./report";
import type { RunQueueReport } from "./report-schema";
import { readTip, type TipState } from "./tip";

export type { QueueOptions } from "./drive";

type Pick = () => Promise<void>;

export const RUN_IN_TASK_WORKTREE = "RunInTaskWorktree";
export const RUN_CONFIG_UNCOMMITTED = "RunConfigUncommitted";
export const RUN_FAILED = "RunFailed";

const CONFIG_FILES = [".ari/config.json", ".ari/packs"];
const NODE_MODULES = "node_modules";
const NOT_IGNORED = 1;
const DONE = "done";
const READY = "ready";
const DRAFT = "draft";

export async function runQueue(launch: string, options: QueueOptions): Promise<RunQueueReport> {
  const root = canonical(launch);
  const paths = await runPaths(root);
  const config = await refusals(root, paths, options);
  const location = resolveLocation(paths, config.run.worktrees);
  const head = (await revision(root, "HEAD")) ?? "";
  const run = nextTimestampId(options.clock(), (id) => existsSync(reportPath(paths, id)));
  const me = currentProcess();
  const taken = takeRunLock(paths, {
    branch: config.run.branch,
    pid: me.pid,
    root,
    run,
    start: me.start,
    startedAt: options.clock(),
  });
  const queue: Queue = {
    branch: config.run.branch,
    config,
    current: null,
    ended: null,
    known: { tip: head },
    location,
    marks: new Map(),
    me,
    options,
    paths,
    picked: new Set(),
    interrupted: new Map(),
    report: emptyReport(run, root, config.run.branch, options.clock()),
    root,
    run,
    stopped: false,
    unavailable: new Map(),
  };
  const release = onInterrupt(() => interrupted(queue));
  try {
    if (taken.tookOver !== null) {
      const old = taken.tookOver;
      queue.report.recovered.push({
        detail: `took over the lock of run ${old.run} (pid ${old.pid})`,
        id: null,
        kind: "lock",
      });
    }
    await ensureExcluded(paths, location);
    queue.report.warnings = await warnings(root, paths, config);
    saveReport(queue);
    pruneReports(paths, run);
    pruneRunFiles(paths, run);
    await work(queue, head);
  } catch (error) {
    const ended = asExit(error);
    queue.ended = ended;
    const current = queue.current;
    if (current !== null) {
      updateLease(paths, current, (lease) => ({ ...lease, reason: reasonOf(ended), state: "unavailable" }));
    }
  } finally {
    release();
  }
  try {
    await finish(queue);
  } finally {
    releaseRunLock(paths, run);
  }
  return queue.report;
}

function asExit(error: unknown): Exit {
  if (error instanceof Exit) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new Exit(
    `ari run --all stopped: ${message}`,
    "Run 'ari run --report' to see what it reached, then 'ari run --all' again",
    FAILURE_EXIT_CODE,
    { cause: error, tag: RUN_FAILED },
  );
}

async function refusals(root: string, paths: RunPaths, options: QueueOptions): Promise<AriConfig> {
  const loaded = (() => {
    try {
      return { config: readConfig(root), error: null };
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      return { config: null, error };
    }
  })();
  const location = resolveLocation(paths, loaded.config?.run.worktrees ?? ".ari-worktrees");
  if (insideLocation(location, root)) {
    throw new Exit(
      "ari run --all runs from a checkout that is not a task worktree",
      `Run it in ${paths.mainCheckout}`,
      FAILURE_EXIT_CODE,
      { tag: RUN_IN_TASK_WORKTREE },
    );
  }
  if (loaded.error !== null || loaded.config === null) throw loaded.error;
  const config = loaded.config;
  for (const route of plannedRoutes(config, options)) {
    selectAgent(config, { agent: options.agent, model: options.model, role: "task", route });
  }
  const branch = config.run.branch;
  const status = await git(root, ["status", "--porcelain", "--untracked-files=all", "--", ...CONFIG_FILES]);
  if (status.stdout.trim().length > 0) {
    throw new Exit(
      `The configuration has uncommitted changes, but task worktrees use the one committed on ${branch}`,
      "Commit .ari/config.json and .ari/packs/, then run 'ari run --all' again",
      FAILURE_EXIT_CODE,
      { tag: RUN_CONFIG_UNCOMMITTED },
    );
  }
  await requireUsableLocation(paths, location);
  const format = await git(root, ["check-ref-format", "--branch", branch], [SUCCESS, NOT_IGNORED, 128]);
  if (format.exitCode !== SUCCESS) {
    throw unusable(`run.branch "${branch}" is not a valid branch name`, "Fix run.branch in .ari/config.json");
  }
  const launchBranch = await git(root, ["symbolic-ref", "-q", "--short", "HEAD"], [SUCCESS, NOT_IGNORED, 128]);
  if (launchBranch.stdout.trim() === branch) {
    throw unusable(
      `${branch} is the branch of the launch checkout ${root}; ari moves it only while no worktree has it`,
      "Check out another branch there, or set run.branch in .ari/config.json",
    );
  }
  await requireUsableBranch(paths, root, branch);
  await requireTrustedConfig({ config, root }, "run tasks");
  refuseLiveLock(paths);
  return config;
}

async function work(queue: Queue, head: string): Promise<void> {
  for (const lease of listLeases(queue.paths)) await recoverOne(queue, lease);
  const rule = await applyStartRule(queue.paths, queue.root, queue.branch, head, queue.run);
  queue.known.tip = rule.tip;
  queue.report.tip = rule.tip;
  queue.report.diverged = rule.diverged;
  saveReport(queue);
  for (;;) {
    if (queue.stopped || queue.ended !== null) return;
    const now = await revision(queue.root, branchRef(queue.branch));
    if (now !== queue.known.tip) {
      queue.ended = movedBranch(queue.paths, queue.branch, now ?? "nothing", queue.known.tip);
      return;
    }
    const tip = await readTip(queue.root, queue.known.tip);
    queue.report.tip = queue.known.tip;
    for (const lease of listLeases(queue.paths)) {
      if (!queue.picked.has(lease.task) && (lease.state === "leftover" || keptWorktree(queue, lease))) {
        dropKept(queue, lease.worktree);
        await recoverOne(queue, lease);
      }
    }
    const next = await pick(queue, tip);
    if (next === null) return;
    await next();
  }
}

async function recoverOne(queue: Queue, lease: Lease): Promise<void> {
  const mine = lease.pid === queue.me.pid && lease.start === queue.me.start;
  if (!mine && !ownerAlive({ pid: lease.pid, start: lease.start }) && existsSync(lease.worktree)) {
    const log = interruptedLog(queue.paths, lease.run, lease.task);
    if (log !== null) queue.interrupted.set(lease.task, log);
  }
  const context = {
    actions: () => null,
    branch: queue.branch,
    clock: queue.options.clock,
    config: queue.config,
    kept: queue.report.kept,
    location: queue.location,
    me: queue.me,
    paths: queue.paths,
    recovered: queue.report.recovered,
    root: queue.root,
  };
  const recovered = await recoverLease(
    {
      ...context,
      actions: (current, state) =>
        state === "blocked"
          ? { command: `ari approve ${current.task} --answer "<answer>"`, cwd: current.worktree }
          : { command: `ari approve ${current.task}`, cwd: current.worktree },
    },
    lease,
  );
  if (recovered.kind === "mark") queue.marks.set(lease.task, recovered.mark);
  if (recovered.kind === "cleanup") await cleanUpIntegrated(queue, lease);
  saveReport(queue);
}

async function pick(queue: Queue, tip: TipState): Promise<Pick | null> {
  for (const lease of listLeases(queue.paths)) {
    if (drivenElsewhere(lease, queue.me))
      keep(queue.report, lease.worktree, `task "${lease.task}" is driven by pid ${lease.pid}`);
  }
  const leases = listLeases(queue.paths).filter((lease) => !keptWorktree(queue, lease));
  for (const [id, mark] of queue.marks) {
    queue.marks.delete(id);
    const lease = leases.find((candidate) => candidate.task === id);
    if (lease !== undefined && !queue.picked.has(id)) return () => driveLease(queue, lease, mark as Mark);
  }
  for (const lease of leases.filter((candidate) => ["waiting", "blocked"].includes(candidate.state))) {
    if (await goesOn(lease)) return () => driveLease(queue, lease, null);
  }
  for (const lease of leases.filter((candidate) => candidate.state === "integration")) {
    if (!queue.picked.has(lease.task) && (await integrationDue(queue, lease)))
      return () => driveLease(queue, lease, null);
  }
  const fresh = await freshTasks(queue, tip);
  if (fresh !== undefined) return () => startNew(queue, fresh);
  const retry = leases.find((lease) => lease.state === "unavailable" && !queue.picked.has(lease.task));
  return retry === undefined ? null : () => driveLease(queue, retry, null);
}

async function goesOn(lease: Lease): Promise<boolean> {
  if (!existsSync(lease.worktree)) return false;
  try {
    const view = await showTask(lease.worktree, lease.task);
    const { record: current } = view.task;
    if (current.status === READY) return trustReady(lease.worktree);
    if (current.status === DONE) return true;
    if (current.status !== "active" || isWaiting(current, view.stage ?? "")) return false;
    if (await frozenInputsChanged(lease.worktree, lease.task)) return false;
    return trustReady(lease.worktree);
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

async function integrationDue(queue: Queue, lease: Lease): Promise<boolean> {
  if (lease.step !== "verify") return true;
  const tip = await revision(queue.root, branchRef(queue.branch));
  const head = await revision(lease.worktree, `refs/heads/${lease.branch}`);
  return tip !== lease.tip || head !== lease.commit;
}

async function freshTasks(queue: Queue, tip: TipState): Promise<Task | undefined> {
  const leased = new Set(listLeases(queue.paths).map((lease) => lease.task));
  const pointed = await pointedTasks(queue.root);
  const packs = availablePacks(tip.projectPacks);
  const candidates = tip.tasks.filter(
    (task) =>
      task.record.status === READY &&
      !leased.has(task.contract.id) &&
      !pointed.has(task.contract.id) &&
      !queue.picked.has(task.contract.id),
  );
  for (const task of startableTasks(tip.tasks, candidates)) {
    const problems = contractProblems(task.contract, packs);
    if (problems.length === 0) return task;
    queue.picked.add(task.contract.id);
    record(queue, {
      action: null,
      branch: null,
      changed: false,
      commit: null,
      design: null,
      id: task.contract.id,
      ...NO_TOTALS,
      outcome: "skipped",
      reason: `the contract has ${problems.length} problem(s): ${problems.join("; ")}`,
      stage: null,
      worktree: null,
    });
  }
  return undefined;
}

async function pointedTasks(root: string): Promise<Set<string>> {
  const pointed = new Set<string>();
  for (const worktree of await worktreeRoots(root)) {
    try {
      const pointer = readActive(await stateDirectory(worktree));
      if (pointer !== null) pointed.add(pointer.task);
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
    }
  }
  return pointed;
}

async function finish(queue: Queue): Promise<void> {
  const { report } = queue;
  try {
    await listings(queue);
  } catch (error) {
    queue.ended ??= asExit(error);
  }
  report.state = queue.ended === null ? "finished" : "failed";
  if (queue.ended !== null) report.reason = reasonOf(queue.ended);
  report.endedAt = queue.options.clock();
  saveReport(queue);
}

async function listings(queue: Queue): Promise<void> {
  const { report } = queue;
  for (const lease of listLeases(queue.paths)) {
    if (report.tasks.some((task) => task.id === lease.task)) continue;
    report.tasks.push({ ...entryOf(queue, lease, null), stage: await stageOf(lease.worktree, lease.task) });
  }
  const tipCommit = await revision(queue.root, branchRef(queue.branch));
  if (tipCommit === null) return;
  const tip = await readTip(queue.root, tipCommit);
  const statusAtTip = new Map(tip.tasks.map((task) => [task.contract.id, task.record.status]));
  const leased = new Set(listLeases(queue.paths).map((lease) => lease.task));
  report.waitingOn = tip.tasks
    .filter((task) => task.record.status === READY && !leased.has(task.contract.id))
    .flatMap((task) => {
      const dependsOn = task.contract.depends.filter((id) => statusAtTip.get(id) !== DONE);
      return dependsOn.length === 0 ? [] : [{ dependsOn, id: task.contract.id }];
    });
  const drafts = tip.tasks.filter((task) => task.record.status === DRAFT).map((task) => task.contract.id);
  report.drafts = drafts.map((id) => ({ id, worktree: null }));
  for (const lease of listLeases(queue.paths)) {
    if (!existsSync(lease.worktree)) continue;
    const local = listTasks(lease.worktree, readConfig(lease.worktree)).tasks;
    for (const task of local) {
      const id = task.contract.id;
      if (task.record.status === DRAFT && !drafts.includes(id)) report.drafts.push({ id, worktree: lease.worktree });
    }
  }
  const launch = listTasks(queue.root, queue.config).tasks;
  report.notOnBranch = launch
    .filter((task) => task.record.status === READY)
    .map((task) => task.contract.id)
    .filter((id) => !statusAtTip.has(id) || statusAtTip.get(id) === DRAFT);
  foreignDirectories(queue);
}

function foreignDirectories(queue: Queue): void {
  const { path } = queue.location;
  if (!existsSync(path)) return;
  const leased = new Set(listLeases(queue.paths).map((lease) => canonical(lease.worktree)));
  for (const name of readdirSync(path)) {
    const directory = join(path, name);
    if (!leased.has(canonical(directory)))
      keep(queue.report, directory, "no run lease names it, so ari leaves it alone");
  }
}

async function warnings(root: string, paths: RunPaths, config: AriConfig): Promise<string[]> {
  if (config.run.setup.length > 0 || !existsSync(join(paths.mainCheckout, NODE_MODULES))) return [];
  const ignored = await git(root, ["check-ignore", "-q", "--", `${NODE_MODULES}/`], [SUCCESS, NOT_IGNORED]);
  if (ignored.exitCode !== SUCCESS) return [];
  return [
    `run.setup is empty, so packages in task worktrees resolve from ${join(paths.mainCheckout, NODE_MODULES)}; set run.setup to install them in each worktree`,
  ];
}

function keptWorktree(queue: Queue, lease: Lease): boolean {
  return queue.report.kept.some((entry) => canonical(entry.worktree) === canonical(lease.worktree));
}

function dropKept(queue: Queue, worktree: string): void {
  const index = queue.report.kept.findIndex((entry) => canonical(entry.worktree) === canonical(worktree));
  if (index !== -1) queue.report.kept.splice(index, 1);
}

async function interrupted(queue: Queue): Promise<void> {
  const id = queue.current;
  const agent = id === null ? null : (readLease(queue.paths, id)?.agent ?? null);
  if (agent !== null) await stopProvenGroup(agent);
  queue.report.state = "interrupted";
  queue.report.endedAt = queue.options.clock();
  saveReport(queue);
  releaseRunLock(queue.paths, queue.run);
}

function emptyReport(run: string, root: string, branch: string, at: string): RunQueueReport {
  return {
    branch,
    diverged: false,
    drafts: [],
    endedAt: null,
    kept: [],
    notOnBranch: [],
    reason: null,
    recovered: [],
    root,
    run,
    startedAt: at,
    state: "running",
    tasks: [],
    tip: null,
    version: 1,
    waitingOn: [],
    warnings: [],
  };
}

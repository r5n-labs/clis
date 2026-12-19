import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { AriConfig, Task } from "../../domain/types";
import { selectAgent } from "../agent-process";
import { haltIfInterrupted, onInterrupt } from "../interrupts";
import { nextTimestampId } from "../ledger-files";
import { currentProcess, stopProvenGroup } from "../process-identity";
import { SUCCESS } from "../repo";
import { pruneRunFiles } from "../run-ledger/retention";
import { plannedRoutes } from "../run-loop";
import { runNotifier, SILENT_NOTIFIER } from "../run-notify/notifier";
import { runPool, type WorkerPool, workerPool } from "../run-workers";
import { listTasks, readConfig } from "../store";
import { requireTrustedConfig } from "../trust/guard";
import { adoptLive, awaitAdopted, recoverLeftovers, recoverOne } from "./adoption";
import { startWithinTask } from "./boundary";
import { applyStartRule, branchRef, requireUsableBranch, unusable } from "./branch";
import { candidates, currentTip } from "./candidates";
import { entryOf, type Queue, type QueueOptions, runLoop, saveReport, stageOf } from "./drive";
import { git, reasonOf, revision } from "./git";
import { markInterrupted } from "./hooks";
import { keep } from "./kept";
import { listLeases, readLease, updateLease } from "./lease";
import { ensureExcluded, insideLocation, requireUsableLocation, resolveLocation } from "./location";
import { RUN_IN_TASK_WORKTREE, refuseLiveLock, releaseRunLock, takeRunLock } from "./lock";
import { canonical, type RunPaths, reportPath, runPaths } from "./paths";
import { pruneReports } from "./report";
import type { RunQueueReport } from "./report-schema";
import { readInTaskWorktree } from "./task-view";
import { readTip } from "./tip";

export type { QueueOptions } from "./drive";

export const RUN_CONFIG_UNCOMMITTED = "RunConfigUncommitted";
export const RUN_FAILED = "RunFailed";

const CONFIG_FILES = [".ari/config.json", ".ari/packs"];
const NODE_MODULES = "node_modules";
const NOT_IGNORED = 1;
const DONE = "done";
const READY = "ready";
const DRAFT = "draft";
const NOTHING_BUSY: ReadonlySet<string> = new Set();
const NOTHING_DONE: ReadonlySet<string> = new Set();

export async function runQueue(launch: string, options: QueueOptions): Promise<RunQueueReport> {
  const root = canonical(launch);
  const paths = await runPaths(root);
  const config = await refusals(root, paths, options);
  const location = resolveLocation(paths, config.run.worktrees);
  const head = (await revision(root, "HEAD")) ?? "";
  const run = nextTimestampId(options.clock(), (id) => existsSync(reportPath(paths, id)));
  const me = currentProcess();
  const workers = options.workers ?? config.run.workers;
  const taken = takeRunLock(paths, {
    branch: config.run.branch,
    pid: me.pid,
    root,
    run,
    start: me.start,
    startedAt: options.clock(),
  });
  const report: RunQueueReport = { ...emptyReport(run, root, config.run.branch, options.clock()), workers };
  const queue: Queue = {
    branch: config.run.branch,
    config,
    current: null,
    ended: null,
    known: { tip: head },
    location,
    marks: new Map(),
    me,
    notify: SILENT_NOTIFIER,
    options,
    paths,
    picked: new Set(),
    driving: new Set(),
    interrupted: new Map(),
    report,
    root,
    run,
    stopped: false,
    unavailable: new Map(),
    adopted: new Map(),
    drivers: new Map(),
    loop: runLoop,
    worker: new Map(),
    workers,
  };
  const pool = workers > 1 ? workerPool(queue) : null;
  const release = onInterrupt(async () => {
    const driven = drivenTasks(queue, pool);
    await pool?.stop();
    await interrupted(queue, driven);
  });
  try {
    queue.notify = runNotifier({ clock: options.clock, config, paths, report, root });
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
    await work(queue, head, pool);
  } catch (error) {
    await haltIfInterrupted();
    await pool?.stop();
    const ended = asExit(error);
    queue.ended = ended;
    const current = queue.current;
    if (current !== null) {
      updateLease(paths, current, (lease) => ({ ...lease, reason: reasonOf(ended), state: "unavailable" }));
    }
  }
  try {
    await finish(queue);
  } finally {
    release();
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

async function work(queue: Queue, head: string, pool: ReturnType<typeof workerPool> | null): Promise<void> {
  for (const lease of listLeases(queue.paths)) await recoverOne(queue, lease);
  const rule = await applyStartRule(queue.paths, queue.root, queue.branch, head, queue.run);
  queue.known.tip = rule.tip;
  queue.report.tip = rule.tip;
  queue.report.diverged = rule.diverged;
  saveReport(queue);
  if (pool !== null) return runPool(queue, pool);
  for (;;) {
    await queue.notify.flush();
    if (queue.stopped || queue.ended !== null) return;
    const tip = await currentTip(queue);
    if (tip === null) return;
    await recoverLeftovers(queue, NOTHING_BUSY);
    await adoptLive(queue);
    if (queue.adopted.size > 0) {
      await awaitAdopted(queue);
      continue;
    }
    const [next] = await candidates(queue, tip, NOTHING_BUSY);
    if (next === undefined) return;
    await startWithinTask(queue, next.id, next.start);
    await queue.notify.flush();
  }
}

async function finish(queue: Queue): Promise<void> {
  await haltIfInterrupted();
  const { report } = queue;
  const done = await doneAfterListings(queue);
  await haltIfInterrupted();
  report.state = queue.ended === null ? "finished" : "failed";
  if (queue.ended !== null) report.reason = reasonOf(queue.ended);
  report.endedAt = queue.options.clock();
  queue.notify.runEnded(done);
  await queue.notify.flush();
  await haltIfInterrupted();
  report.warnings.push(...queue.notify.warnings());
  saveReport(queue);
}

async function doneAfterListings(queue: Queue): Promise<ReadonlySet<string>> {
  try {
    return await listings(queue);
  } catch (error) {
    queue.ended ??= asExit(error);
    return NOTHING_DONE;
  }
}

async function listings(queue: Queue): Promise<ReadonlySet<string>> {
  const { report } = queue;
  for (const lease of listLeases(queue.paths)) {
    if (report.tasks.some((task) => task.id === lease.task)) continue;
    report.tasks.push({ ...entryOf(queue, lease, null), stage: await stageOf(lease.worktree, lease.task) });
  }
  const tipCommit = await revision(queue.root, branchRef(queue.branch));
  if (tipCommit === null) return NOTHING_DONE;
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
    for (const task of listedDrafts(queue, lease.worktree, lease.task)) {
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
  return new Set(tip.tasks.filter((task) => task.record.status === DONE).map((task) => task.contract.id));
}

function listedDrafts(queue: Queue, worktree: string, id: string): Task[] {
  try {
    const operation = `listing the tasks of ${worktree}`;
    return readInTaskWorktree(worktree, id, operation, () => listTasks(worktree, readConfig(worktree)).tasks);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    queue.report.warnings.push(`the drafts of the task worktree ${worktree} are left out: ${reasonOf(error)}`);
    return [];
  }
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

async function interrupted(queue: Queue, driven: ReadonlySet<string>): Promise<void> {
  const id = queue.current;
  const agent = id === null ? null : (readLease(queue.paths, id)?.agent ?? null);
  for (const task of driven) markInterrupted(queue.paths, task, queue.options.clock);
  if (agent !== null) await stopProvenGroup(agent);
  queue.notify.interrupted();
  queue.report.state = "interrupted";
  queue.report.endedAt = queue.options.clock();
  saveReport(queue);
  releaseRunLock(queue.paths, queue.run);
}

function drivenTasks(queue: Queue, pool: WorkerPool | null): ReadonlySet<string> {
  const current = queue.current === null ? [] : [queue.current];
  const children = pool === null ? [] : [...pool.running.keys()];
  return new Set([...current, ...queue.driving, ...children]);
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
    workers: 1,
  };
}

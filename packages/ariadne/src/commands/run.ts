import { args, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import {
  MAX_RUN_WORKERS,
  MAX_WATCH_INTERVAL_SECONDS,
  MIN_WATCH_INTERVAL_SECONDS,
  watchIntervalInRange,
} from "../domain/config";
import { systemClock } from "../services/clock";
import { holdRun } from "../services/run-handshake";
import { runAgent } from "../services/run-loop";
import { git, revision } from "../services/run-queue/git";
import { runPaths } from "../services/run-queue/paths";
import { runQueue } from "../services/run-queue/queue";
import { newestReport } from "../services/run-queue/report";
import type { RunQueueReport } from "../services/run-queue/report-schema";
import { runWatch } from "../services/run-watch/watch";
import { renderQueue, renderRun, renderWatch } from "./run-render";
import { modelOption, optionalText, projectRoot, requireOutsideRun } from "./shared";

type RunFlags = {
  all: boolean;
  report: boolean;
  watch: boolean;
  task?: string;
  agent?: string;
  model?: string;
  workers?: number;
  interval?: number;
};
type RunMode = "all" | "watch" | "report" | "one";

const REPORT_ONLY = "--report only reads the last run's report";
const REPORT_FORM = "Run 'ari run --report'";
const WORKERS_RANGE = `--workers takes a whole number from 1 to ${MAX_RUN_WORKERS}`;
const WORKERS_HINT = `Pass --workers <1-${MAX_RUN_WORKERS}>, or leave it out to use run.workers (default 1)`;
const INTERVAL_RANGE = `--interval takes a whole number of seconds from ${MIN_WATCH_INTERVAL_SECONDS} to ${MAX_WATCH_INTERVAL_SECONDS}`;
const INTERVAL_HINT = `Pass --interval <${MIN_WATCH_INTERVAL_SECONDS}-${MAX_WATCH_INTERVAL_SECONDS}>, or leave it out to use run.watchIntervalSeconds (default 60)`;

export const run = defineCommand({
  args: args({
    agent: { description: "Agent name from config.agents (default: the routing for each stage)", type: "string" },
    all: {
      default: false,
      description: "Run every ready task, each in its own worktree and branch, and integrate it on run.branch",
      type: "boolean",
    },
    interval: {
      description: `With --watch, seconds between checks for new work, ${MIN_WATCH_INTERVAL_SECONDS} to ${MAX_WATCH_INTERVAL_SECONDS} (default: run.watchIntervalSeconds, else 60)`,
      type: "number",
    },
    model: { description: "Model for the agent, overriding its model and the routing's", type: "string" },
    report: {
      default: false,
      description: "Print the newest report of 'ari run --all' in this clone, live while a run is going",
      type: "boolean",
    },
    task: { description: "Task id (defaults to the active task, then the next startable one)", type: "string" },
    watch: {
      default: false,
      description:
        "With --all, keep watching: run each pass as an ordinary 'ari run --all' and start the next one when new work may be there",
      type: "boolean",
    },
    workers: {
      description: `With --all, run up to this many tasks at once, 1 to ${MAX_RUN_WORKERS}; more than 1 runs each task in its own worker process (default: run.workers, else 1)`,
      type: "number",
    },
  }),
  description:
    "Drive a task headlessly with agents until it is done, blocked, waiting for a person or unavailable; --all runs every ready task in its own worktree, --watch keeps it running as new work arrives, --report shows the last such run",
  examples: [
    "ari run --agent claude",
    "ari run --agent codex --model gpt-5.5 --task add-profile-inheritance --json",
    "ari run --all --agent claude",
    "ari run --all --workers 2",
    "ari run --all --watch --interval 30",
    "ari run --report",
    "ari run --json",
  ],
  json: true,
  name: "run",
  tier: "advanced",
  run: async (ctx) => {
    const flags: RunFlags = ctx.args;
    const mode = runMode(flags);
    if (mode === "report") {
      const root = await projectRoot();
      const report = newestReport(await runPaths(root));
      const ahead = await aheadOfHead(root, report);
      ctx.output.result(report, (shown) => renderQueue(shown, ahead));
      return undefined;
    }
    requireOutsideRun("ari run");
    const agent = optionalText(flags.agent, "--agent");
    const model = modelOption(flags.model, "--model");
    const root = await projectRoot();
    if (mode === "watch") {
      const options = { agent, clock: systemClock, intervalSeconds: flags.interval, model, workers: flags.workers };
      const result = await runWatch(root, options);
      ctx.output.result(result, renderWatch);
      return FAILURE_EXIT_CODE;
    }
    if (mode === "all") {
      const output = ctx.json ? "stderr" : "inherit";
      const workers = flags.workers;
      const report = await runQueue(root, { agent, clock: systemClock, model, output, workers });
      const ahead = await aheadOfHead(root, report);
      ctx.output.result(report, (shown) => renderQueue(shown, ahead));
      return queueSucceeded(report) ? undefined : FAILURE_EXIT_CODE;
    }
    const held = await holdRun(root, optionalText(flags.task, "--task"), systemClock);
    try {
      const report = await runAgent(root, { agent, model, output: ctx.json ? "stderr" : "inherit", ...held.options });
      ctx.output.result(report, renderRun);
      return report.outcome === "done" ? undefined : FAILURE_EXIT_CODE;
    } finally {
      held.release();
    }
  },
});

function workersInRange(workers: number): boolean {
  return Number.isInteger(workers) && workers >= 1 && workers <= MAX_RUN_WORKERS;
}

function runMode(flags: RunFlags): RunMode {
  if (flags.report) {
    const extra = [flags.task, flags.agent, flags.model, flags.workers, flags.interval].some(
      (value) => value !== undefined,
    );
    if (flags.all || flags.watch || extra) throw new UsageError(REPORT_ONLY, REPORT_FORM);
    return "report";
  }
  if (flags.watch && !flags.all) throw new UsageError("--watch needs --all", "Run 'ari run --all --watch'");
  if (flags.interval !== undefined && !flags.watch) {
    throw new UsageError("--interval needs --watch", "Run 'ari run --all --watch --interval <seconds>'");
  }
  if (flags.interval !== undefined && !watchIntervalInRange(flags.interval)) {
    throw new UsageError(INTERVAL_RANGE, INTERVAL_HINT);
  }
  if (flags.workers !== undefined && !flags.all) {
    throw new UsageError("--workers needs --all", "Run 'ari run --all --workers <n>'");
  }
  if (flags.workers !== undefined && !workersInRange(flags.workers)) throw new UsageError(WORKERS_RANGE, WORKERS_HINT);
  if (flags.all && flags.task !== undefined) {
    throw new UsageError(
      "--all runs every ready task and --task runs one",
      "Run 'ari run --all' or 'ari run --task <id>'",
    );
  }
  if (flags.task !== undefined) optionalText(flags.task, "--task");
  if (!flags.all) return "one";
  return flags.watch ? "watch" : "all";
}

function queueSucceeded(report: RunQueueReport): boolean {
  return (
    report.state === "finished" &&
    report.waitingOn.length === 0 &&
    report.tasks.every((task) => task.outcome === "integrated")
  );
}

async function aheadOfHead(root: string, report: RunQueueReport): Promise<boolean> {
  const head = await revision(root, "HEAD");
  if (report.tip === null || head === null) return false;
  const count = await git(root, ["rev-list", "--count", `${head}..${report.tip}`], [0, 128]);
  return Number(count.stdout.trim()) > 0;
}

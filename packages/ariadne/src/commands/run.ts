import { args, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { systemClock } from "../services/clock";
import { nextTimestampId } from "../services/ledger-files";
import { currentProcess } from "../services/process-identity";
import { type LoopHooks, runAgent } from "../services/run-loop";
import { git, revision } from "../services/run-queue/git";
import { leaseHooks, leaseOfWorktree, takeLease } from "../services/run-queue/hooks";
import { runPaths } from "../services/run-queue/paths";
import { runQueue } from "../services/run-queue/queue";
import { newestReport } from "../services/run-queue/report";
import type { RunQueueReport } from "../services/run-queue/report-schema";
import { renderQueue, renderRun } from "./run-render";
import { optionalText, projectRoot, requireOutsideRun } from "./shared";

type RunFlags = { all: boolean; report: boolean; task?: string; agent?: string; model?: string };
type RunMode = "all" | "report" | "one";

const REPORT_ONLY = "--report only reads the last run's report";
const REPORT_FORM = "Run 'ari run --report'";

export const run = defineCommand({
  args: args({
    agent: { description: "Agent name from config.agents (default: the routing for each stage)", type: "string" },
    all: {
      default: false,
      description: "Run every ready task, each in its own worktree and branch, and integrate it on run.branch",
      type: "boolean",
    },
    model: { description: "Model for the agent, overriding its model and the routing's", type: "string" },
    report: {
      default: false,
      description: "Print the newest report of 'ari run --all' in this clone, live while a run is going",
      type: "boolean",
    },
    task: { description: "Task id (defaults to the active task, then the next startable one)", type: "string" },
  }),
  description:
    "Drive a task headlessly with agents until it is done, blocked, waiting for a person or unavailable; --all runs every ready task in its own worktree, --report shows the last such run",
  examples: [
    "ari run --agent claude",
    "ari run --agent codex --model gpt-5.5 --task add-profile-inheritance --json",
    "ari run --all --agent claude",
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
    const model = optionalText(flags.model, "--model");
    const root = await projectRoot();
    if (mode === "all") {
      const output = ctx.json ? "stderr" : "inherit";
      const report = await runQueue(root, { agent, clock: systemClock, model, output });
      const ahead = await aheadOfHead(root, report);
      ctx.output.result(report, (shown) => renderQueue(shown, ahead));
      return queueSucceeded(report) ? undefined : FAILURE_EXIT_CODE;
    }
    const held = await personHold(root);
    const report = await runAgent(root, {
      agent,
      model,
      output: ctx.json ? "stderr" : "inherit",
      task: optionalText(flags.task, "--task"),
      ...held,
    });
    ctx.output.result(report, renderRun);
    return report.outcome === "done" ? undefined : FAILURE_EXIT_CODE;
  },
});

function runMode(flags: RunFlags): RunMode {
  if (flags.report) {
    if (flags.all || flags.task !== undefined || flags.agent !== undefined || flags.model !== undefined) {
      throw new UsageError(REPORT_ONLY, REPORT_FORM);
    }
    return "report";
  }
  if (flags.all && flags.task !== undefined) {
    throw new UsageError(
      "--all runs every ready task and --task runs one",
      "Run 'ari run --all' or 'ari run --task <id>'",
    );
  }
  if (flags.task !== undefined) optionalText(flags.task, "--task");
  return flags.all ? "all" : "one";
}

function queueSucceeded(report: RunQueueReport): boolean {
  return (
    report.state === "finished" &&
    report.waitingOn.length === 0 &&
    report.tasks.every((task) => task.outcome === "integrated")
  );
}

async function personHold(root: string): Promise<{ runId?: string; hooks?: LoopHooks }> {
  const paths = await runPaths(root);
  const lease = leaseOfWorktree(paths, root);
  if (lease === null) return {};
  const runId = nextTimestampId(systemClock(), () => false);
  takeLease(paths, lease.task, currentProcess(), runId, systemClock);
  return { hooks: leaseHooks(paths, lease.task, systemClock, null), runId };
}

async function aheadOfHead(root: string, report: RunQueueReport): Promise<boolean> {
  const head = await revision(root, "HEAD");
  if (report.tip === null || head === null) return false;
  const count = await git(root, ["rev-list", "--count", `${head}..${report.tip}`], [0, 128]);
  return Number(count.stdout.trim()) > 0;
}

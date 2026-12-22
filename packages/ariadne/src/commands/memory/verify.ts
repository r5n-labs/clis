import { args, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { escapeHidden } from "../../domain/visible-text";
import { DEFAULT_REPLAY_SINCE, type ReplayReport, replay } from "../../services/replay";
import {
  type CheckRun,
  NOT_RERUN,
  shortCommit,
  type VerifyMode,
  type VerifyReport,
  verify as verifyTasks,
} from "../../services/verify";
import { projectRoot } from "../shared";

const REPLAY_FORM = "ari verify --replay [--since <ref>]";
const LINE_BREAK = "\n";
const LINE_BREAKS = /\n/g;
const ESCAPED_LINE_BREAK = "\\u000a";
const PROGRESS_PREFIX = "ari verify: ";
const LEGACY_WORKFLOW_COMMAND = /##\[/g;
const FULLWIDTH_LEFT_SQUARE_BRACKET = 0xff3b;
const INERT_LEGACY_COMMAND = `##${String.fromCodePoint(FULLWIDTH_LEFT_SQUARE_BRACKET)}`;
const REPORT_GUTTER = "      | ";
const REPLAY_GUTTER = "    | ";

export const verify = defineCommand({
  name: "verify",
  tier: "advanced",
  description:
    "Check tasks against git history: recompute the gates git can prove, list the rest as attested and fail changes that no task covers; or replay checks with --replay",
  args: args({
    all: { default: false, description: "Verify every done task over the whole history of HEAD", type: "boolean" },
    base: {
      description:
        "CI mode: verify the commits from the merge base of this reference and HEAD to HEAD, under the policy at this reference",
      type: "string",
    },
    replay: {
      default: false,
      description: "Re-run the checks of done tasks whose scope changed since --since",
      type: "boolean",
    },
    since: {
      description: `With --replay: the reference to compare with (default: ${DEFAULT_REPLAY_SINCE})`,
      type: "string",
    },
  }),
  json: true,
  examples: [
    "ari verify",
    "ari verify --base origin/develop",
    "ari verify --all --json",
    "ari verify --replay --since origin/develop --json",
  ],
  run: async (ctx) => {
    const { all, base, replay: replaying, since } = ctx.args;
    if (replaying) {
      if (all || base !== undefined) {
        throw new UsageError(`--replay cannot be combined with ${all ? "--all" : "--base"}`, `Run '${REPLAY_FORM}'`);
      }
      const report = await replay(await projectRoot(), { notify: progressLine, since: since ?? DEFAULT_REPLAY_SINCE });
      ctx.output.result(report, renderReplay);
      return report.regressed.length === 0 ? undefined : FAILURE_EXIT_CODE;
    }
    if (since !== undefined) throw new UsageError("--since applies only with --replay", `Run '${REPLAY_FORM}'`);
    if (all && base !== undefined) throw new UsageError("--all and --base exclude each other", "Pass one of them");
    const mode: VerifyMode =
      base !== undefined ? { kind: "base", ref: base } : all ? { kind: "all" } : { kind: "local" };
    const report = await verifyTasks(await projectRoot(), mode, { notify: progressLine });
    ctx.output.result(report, renderVerify);
    return report.failed.length === 0 && report.uncovered.length === 0 ? undefined : FAILURE_EXIT_CODE;
  },
});

function progressLine(message: string): void {
  process.stderr.write(`${PROGRESS_PREFIX}${inert(oneLine(message))}${LINE_BREAK}`);
}

function renderVerify(report: VerifyReport): string {
  const { configChanges, tasks, uncovered } = report;
  if (tasks.length === 0 && configChanges.length === 0 && uncovered.length === 0) return "No task to verify";
  const policy = report.ref === null ? "the pushed commits that the unpushed ones build on" : report.ref;
  const lines = [
    ...taskLines(report),
    ...configChanges.flatMap(({ details, path }) => [
      `configuration changed: ${path}`,
      ...details.map((detail) => `  ${detail}`),
    ]),
    ...uncovered.map(
      ({ commit, path }) =>
        `uncovered ${shortCommit(commit)} ${path}: no task's scope and window covers it (requireTask is true at ${policy})`,
    ),
  ];
  return lines.map(oneLine).join(LINE_BREAK);
}

function taskLines(report: VerifyReport): string[] {
  const shown = new Map<string, string>();
  return report.tasks.flatMap((task) => {
    const stage = task.stage === null ? "" : ` (${task.stage})`;
    const mismatches = task.gates
      .filter((gate) => !gate.ok)
      .flatMap((gate) => [
        `  ${gate.gate}: recorded ${verdict(gate.recorded)}, now ${verdict(gate.current)}`,
        ...gate.details.map((detail) => `    ${detail}`),
        ...(gate.failing ?? []).flatMap((run) => outputLines(run, `${task.task} ${gate.gate}`, shown)),
      ]);
    const problems = task.problems.map((problem) => `  ${problem}`);
    const attested = task.attested.map(
      ({ gate, reason, stage }) => `  attested: ${gate}${stage.length === 0 ? "" : ` (${stage})`}: ${reason}`,
    );
    const skipped = task.attested.some(({ reason }) => reason === NOT_RERUN);
    const empty = task.ok && task.gates.length === 0 && !skipped ? " (nothing to reproduce)" : "";
    return [`${task.ok ? "ok" : "FAILED"} ${task.task}${stage}${empty}`, ...problems, ...mismatches, ...attested];
  });
}

function outputLines(run: CheckRun, where: string, shown: Map<string, string>): string[] {
  const heading = `    ${run.name} (${run.command})`;
  const key = JSON.stringify([run.command, run.expect, run.exitCode, run.timedOut, run.outputTail]);
  const first = shown.get(key);
  if (first !== undefined) return [inert(`${heading} output: shown above under ${first}`)];
  shown.set(key, where);
  const tail = tailLines(run.outputTail, REPORT_GUTTER);
  if (tail.length === 0) return [inert(`${heading} printed no output`)];
  return [`${heading} output:`, ...tail].map(inert);
}

function tailLines(text: string, gutter: string): string[] {
  const trimmed = text.trimEnd();
  return trimmed.length === 0 ? [] : trimmed.split(LINE_BREAK).map((line) => `${gutter}${line}`);
}

function inert(line: string): string {
  return line.replace(LEGACY_WORKFLOW_COMMAND, INERT_LEGACY_COMMAND);
}

function oneLine(text: string): string {
  return escapeHidden(text).replace(LINE_BREAKS, ESCAPED_LINE_BREAK);
}

function renderReplay(report: ReplayReport): string {
  const header = `Replayed ${report.tasks.length} done tasks against ${report.since} (${report.changed} changed files)`;
  const lines = report.tasks.flatMap((task) => {
    if (task.ok) return [`ok ${task.task}`];
    const failing = task.checks.filter((check) => !check.ok);
    const cited = task.knowledge.length === 0 ? [] : [`  cited by: ${task.knowledge.join(", ")}`];
    return [
      `REGRESSED ${task.task}`,
      ...failing.flatMap((check) => [
        `  ${check.name} should ${check.expect}: ${check.command}`,
        ...tailLines(check.outputTail, REPLAY_GUTTER),
      ]),
      ...cited,
    ];
  });
  return [header, ...lines].map((line) => inert(oneLine(line))).join(LINE_BREAK);
}

function verdict(ok: boolean): string {
  return ok ? "passed" : "failed";
}

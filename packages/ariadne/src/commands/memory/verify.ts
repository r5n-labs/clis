import { args, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { escapeHidden } from "../../domain/visible-text";
import { DEFAULT_REPLAY_SINCE, type ReplayReport, replay } from "../../services/replay";
import {
  NOT_RERUN,
  shortCommit,
  type VerifyMode,
  type VerifyReport,
  verify as verifyTasks,
} from "../../services/verify";
import { projectRoot } from "../shared";

const REPLAY_FORM = "ari verify --replay [--since <ref>]";
const LINE_BREAKS = /\n/g;
const ESCAPED_LINE_BREAK = "\\u000a";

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
      const report = await replay(await projectRoot(), { since: since ?? DEFAULT_REPLAY_SINCE });
      ctx.output.result(report, renderReplay);
      return report.regressed.length === 0 ? undefined : FAILURE_EXIT_CODE;
    }
    if (since !== undefined) throw new UsageError("--since applies only with --replay", `Run '${REPLAY_FORM}'`);
    if (all && base !== undefined) throw new UsageError("--all and --base exclude each other", "Pass one of them");
    const mode: VerifyMode =
      base !== undefined ? { kind: "base", ref: base } : all ? { kind: "all" } : { kind: "local" };
    const report = await verifyTasks(await projectRoot(), mode);
    ctx.output.result(report, renderVerify);
    return report.failed.length === 0 && report.uncovered.length === 0 ? undefined : FAILURE_EXIT_CODE;
  },
});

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
  return lines.map(oneLine).join("\n");
}

function taskLines(report: VerifyReport): string[] {
  return report.tasks.flatMap((task) => {
    const stage = task.stage === null ? "" : ` (${task.stage})`;
    const mismatches = task.gates
      .filter((gate) => !gate.ok)
      .flatMap((gate) => [
        `  ${gate.gate}: recorded ${verdict(gate.recorded)}, now ${verdict(gate.current)}`,
        ...gate.details.map((detail) => `    ${detail}`),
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
        indent(check.outputTail),
      ]),
      ...cited,
    ];
  });
  return [header, ...lines].join("\n");
}

function indent(text: string): string {
  return text
    .trimEnd()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}

function verdict(ok: boolean): string {
  return ok ? "passed" : "failed";
}

import {
  args,
  Cancel,
  type CommandContext,
  cancel,
  color,
  confirm,
  Exit,
  FAILURE_EXIT_CODE,
  intro,
  log,
  note,
  outro,
  spinner,
  UsageError,
} from "@r5n/cli-core";
import { type AriadneState, defineCommand } from "../define-command";
import { signingSetup } from "../services/decisions/git-signing";
import { flagAnswers, hasChoices, type InstallFlags, unattendedAnswers } from "../services/install/answers";
import { type ExecutionEvents, executePlan } from "../services/install/apply";
import { CHANGED_ACTIONS, INSTALL_AGENT_NAMES, planInstall } from "../services/install/planner";
import { integrationReport } from "../services/install/report";
import { resumeCommands } from "../services/install/resume";
import { selfCheck } from "../services/install/self-check";
import { SIGNING_COMMAND } from "../services/install/signing";
import { detectInstallState } from "../services/install/state";
import type { InstallAnswers, InstallCheck, InstallPlan, InstallState, TargetReport } from "../services/install/types";
import { pendingImport } from "../services/memory-import/candidates";
import { carryTrust } from "../services/trust/carry";
import { planDrift } from "./install-check";
import { promptAnswers } from "./install-prompts";
import {
  checksText,
  type InstallReport,
  nextCommands,
  planText,
  renderReport,
  resultLine,
  resumeLines,
  statusText,
  summaryText,
  targetName,
  undoLines,
  warningText,
} from "./install-render";
import { projectRoot, requireOutsideRun } from "./shared";

const NOTE_FORMAT = { format: (line: string) => line };
const RUN_SETUP_COMMAND = "ari install --run-setup";

const installArgs = args({
  agent: { description: `Agents to set up, comma-separated: ${INSTALL_AGENT_NAMES.join(", ")}`, type: "string" },
  check: {
    description: "Write nothing and exit 1 unless the plan is up to date and every check passes (for CI)",
    type: "boolean",
  },
  dryRun: { alias: "d", description: "Show the plan and write nothing", type: "boolean" },
  gitHooks: { description: "Install the pre-commit and pre-push git hooks", type: "boolean" },
  hooks: { description: "Install each agent's hooks", type: "boolean" },
  pack: { description: "Default methodology pack for new tasks, written to .ari/config.json", type: "string" },
  reviewAgent: { description: "Agent for the review gate and 'ari review' (with --task-agent)", type: "string" },
  reviewModel: { description: "Model for the review agent (default: the agent CLI's own)", type: "string" },
  runSetup: {
    description:
      "One command that prepares each run worktree, split into argv without a shell and written to run.setup in .ari/config.json; a person then trusts it",
    type: "string",
  },
  signing: {
    description:
      "Require signed decisions: set decisions.signing to required and list your SSH signing key in .ari/allowed_signers",
    type: "boolean",
  },
  taskAgent: { description: "Agent that 'ari run' gives tasks to (with --review-agent)", type: "string" },
  taskModel: { description: "Model for the task agent (default: the agent CLI's own)", type: "string" },
  yes: {
    alias: "y",
    description: "Accept the recommended defaults: found agents, every supported target, no questions",
    type: "boolean",
  },
});

export const install = defineCommand({
  args: installArgs,
  description:
    "Set up ari here: configuration, the AGENTS.md block, agent hooks, git hooks, agent routing and decision signing, in one guided step",
  examples: [
    "ari install",
    "ari install --pack tdd",
    "ari install --yes",
    "ari install --agent claude --hooks",
    "ari install --git-hooks",
    "ari install --agent claude,codex --yes --check",
    "ari install --signing",
    'ari install --run-setup "bun install"',
    "ari install --dry-run --json",
    "ari install --agent claude,codex --hooks --task-agent claude --review-agent codex --review-model gpt-5.5",
  ],
  json: true,
  name: "install",
  tier: "advanced",
  prompts: true,
  run: async (ctx) => runInstall(ctx),
});

type InstallContext = CommandContext<AriadneState, typeof installArgs>;

async function runInstall(ctx: InstallContext): Promise<number> {
  if (ctx.args.runSetup !== undefined) requireOutsideRun(RUN_SETUP_COMMAND);
  if (ctx.args.signing === true) requireOutsideRun(SIGNING_COMMAND);
  const root = await projectRoot();
  const fixed = flagAnswers(ctx.args);
  const yes = ctx.args.yes === true;
  const check = ctx.args.check === true;
  const dryRun = ctx.args.dryRun === true || check;
  const visual = ctx.interactive;
  const asking = visual && !yes;
  if (fixed.signing === true) requireSigningConfirmation({ dryRun, visual, yes });
  const version = ctx.cli.version ?? "";
  if (visual) intro(`${color.bold("ari install")}  ${color.dim(`Ariadne ${version}`)}`);
  const state = visual
    ? await step("Looking at this repository", () => detectInstallState(root))
    : await detectInstallState(root);
  if (visual) note(statusText(state, version), "This repository", NOTE_FORMAT);
  if (asking && !hasChoices(fixed)) {
    const current = await upToDate(state, root);
    if (current !== null) return finish(ctx, state, current, { check, dryRun, upToDate: true, visual });
  }
  const chosen = await withCancel(visual, () =>
    asking ? promptAnswers(state, fixed) : unattendedAnswers(state, fixed, yes),
  );
  const answers = fixed.signing === true ? { ...chosen, signing: await signingSetup(root) } : chosen;
  const plan = planInstall(state, answers);
  const preview = await executePlan(root, plan, "preview");
  if (visual) showPlan(state, plan, preview.rows, !asking);
  const changes = preview.rows.some((row) => CHANGED_ACTIONS.has(row.action));
  if (preview.failed || dryRun) {
    const rows = preview.rows.map(dryRun ? planned : notWritten);
    const checks = check && !preview.failed ? await previewChecks(visual, state, preview.rows, ctx.args) : [];
    const current = check && !preview.failed && !changes;
    return finish(ctx, state, { checks, plan, rows }, { check, dryRun, upToDate: current, visual });
  }
  if (!changes) {
    const checks = await checked(visual, root, preview.rows);
    return finish(ctx, state, { checks, plan, rows: preview.rows }, { check, dryRun, upToDate: true, visual });
  }
  if (asking) await withCancel(visual, () => approve());
  const applied = await carryTrust(root, () => executePlan(root, plan, "apply", visual ? progress(state) : {}));
  const checks = applied.failed ? [] : await checked(visual, root, applied.rows);
  return finish(ctx, state, { checks, plan, rows: applied.rows }, { check, dryRun, upToDate: false, visual });
}

function requireSigningConfirmation({ dryRun, visual, yes }: { dryRun: boolean; visual: boolean; yes: boolean }): void {
  if (yes) {
    throw new UsageError(
      "--signing needs your confirmation; drop --yes",
      "Run 'ari install --signing' in a terminal and confirm the plan, or add --dry-run to see it",
    );
  }
  if (dryRun || visual) return;
  throw new Exit(
    "'ari install --signing' lists a signing key that CI trusts, so it writes only after a person confirms the plan in a terminal: stdin and stdout must both be terminals, without --json",
    "A person runs 'ari install --signing' in a terminal; add --dry-run to see the plan without writing",
    FAILURE_EXIT_CODE,
    { tag: "InstallSigningNeedsTerminal" },
  );
}

async function previewChecks(
  visual: boolean,
  state: InstallState,
  rows: readonly TargetReport[],
  flags: InstallFlags,
): Promise<InstallCheck[]> {
  const checks = await checked(
    visual,
    state.root,
    rows.filter((row) => row.action === "unchanged"),
  );
  const drift = planDrift(state, rows, flags);
  if (drift === null) return checks;
  if (visual) log.error(warningText(`${drift.name}: ${drift.detail}`, drift.hint ?? ""));
  return [drift, ...checks];
}

function planned(row: TargetReport): TargetReport {
  return CHANGED_ACTIONS.has(row.action) ? { ...row, undo: null } : row;
}

function notWritten(row: TargetReport): TargetReport {
  return CHANGED_ACTIONS.has(row.action) ? { ...row, action: "pending", undo: null } : row;
}

type Outcome = { plan: InstallPlan; rows: TargetReport[]; checks: InstallCheck[] };
type FinishOptions = { check: boolean; dryRun: boolean; upToDate: boolean; visual: boolean };

async function upToDate(state: InstallState, root: string): Promise<Outcome | null> {
  if (!state.initialised) return null;
  const defaults = safeDefaults(state);
  if (defaults === null || defaults.agents.length === 0) return null;
  const plan = planInstall(state, defaults);
  const preview = await executePlan(root, plan, "preview");
  if (preview.failed || preview.rows.some((row) => CHANGED_ACTIONS.has(row.action))) return null;
  return { checks: await checked(true, root, preview.rows), plan, rows: preview.rows };
}

function safeDefaults(state: InstallState): InstallAnswers | null {
  try {
    return unattendedAnswers(state, flagAnswers({}), true);
  } catch (error) {
    if (error instanceof UsageError) return null;
    throw error;
  }
}

async function finish(
  ctx: InstallContext,
  state: InstallState,
  outcome: Outcome,
  options: FinishOptions,
): Promise<number> {
  const failed =
    outcome.rows.some((row) => row.action === "failed") ||
    outcome.checks.some((check) => !check.ok) ||
    (options.check && !options.upToDate);
  const integrations = await integrationReport(state);
  const report: InstallReport = {
    agents: integrations.agents,
    check: options.check,
    checks: outcome.checks,
    dryRun: options.dryRun,
    gitHooks: integrations.gitHooks,
    next: nextCommands(!(options.dryRun || failed) && (await importPendingAt(state.root))),
    ok: !failed,
    resume: options.dryRun || failed ? [] : await resumeCommands(state.root),
    root: state.root,
    routing: outcome.plan.routing,
    targets: outcome.rows,
    upToDate: options.upToDate,
    warnings: outcome.plan.warnings.map(({ code, fix, message }) => ({ code, fix, message })),
  };
  if (options.visual) closing(state, report);
  ctx.output.result(report, options.visual ? undefined : renderReport);
  return failed ? FAILURE_EXIT_CODE : 0;
}

async function importPendingAt(root: string): Promise<boolean> {
  try {
    return (await pendingImport(root)) !== null;
  } catch {
    return false;
  }
}

function closing(state: InstallState, report: InstallReport): void {
  const failure = report.targets.find((row) => row.action === "failed");
  if (failure !== undefined) {
    log.error(warningText(`${targetName(state, failure)}: ${failure.reason ?? ""}`, failure.hint ?? ""));
    outro(
      report.targets.some((row) => CHANGED_ACTIONS.has(row.action)) && !report.dryRun
        ? "Stopped; run 'ari install' again to finish"
        : "Nothing was written",
    );
    return;
  }
  if (report.check) {
    outro(report.ok ? "Up to date: nothing would change and every check passed" : "Not up to date, or a check failed");
    return;
  }
  if (report.dryRun) {
    outro("Dry run: nothing was written");
    return;
  }
  if (report.upToDate) {
    note(summaryText(report), "Everything is up to date", NOTE_FORMAT);
    followUp(report);
    outro(color.dim("To add an agent: ari install --agent <name> --hooks"));
    return;
  }
  note(summaryText(report), report.ok ? "Done" : "Done, with problems", NOTE_FORMAT);
  followUp(report);
  outro(report.ok ? "ari is ready" : "Fix the failed checks, then run 'ari install' again");
}

function followUp(report: InstallReport): void {
  const undo = undoLines(report);
  if (undo.length > 0) note(undo.join("\n"), "To undo", NOTE_FORMAT);
  const resume = resumeLines(report);
  if (resume.length > 0) note(resume.join("\n"), "To get back to your tasks", NOTE_FORMAT);
}

function showPlan(state: InstallState, plan: InstallPlan, rows: readonly TargetReport[], withWarnings: boolean): void {
  if (withWarnings) {
    for (const warning of plan.warnings) log.warn(warningText(warning.message, warning.fix));
  }
  note(planText(rows, state, plan.routing), "Plan", NOTE_FORMAT);
}

async function approve(): Promise<void> {
  if (await confirm({ initialValue: true, message: "Write these changes?" })) return;
  throw new Cancel();
}

async function withCancel<T>(visual: boolean, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (visual && error instanceof Cancel) cancel("Cancelled, nothing changed");
    throw error;
  }
}

async function checked(visual: boolean, root: string, rows: readonly TargetReport[]): Promise<InstallCheck[]> {
  if (!visual) return selfCheck(root, rows);
  const checks = await step("Checking the installation", () => selfCheck(root, rows));
  if (checks.length === 0) return checks;
  const failing = checks.filter((check) => !check.ok);
  note(checksText(checks), failing.length === 0 ? "Self-check passed" : "Self-check found problems", NOTE_FORMAT);
  for (const check of failing) log.error(warningText(`${check.name}: ${check.detail}`, check.hint ?? ""));
  return checks;
}

function progress(state: InstallState): ExecutionEvents {
  const active = spinner();
  return {
    done: (_target, rows) => active.stop(resultLine(state, rows)),
    failed: (target, row) =>
      active.error(`${targetName(state, row)} failed${target.file === null ? "" : ` (${target.file})`}`),
    start: (target) =>
      active.start(
        `Writing ${target.file ?? targetName(state, { agent: target.agent, file: target.file, kind: target.kind })}`,
      ),
  };
}

async function step<T>(message: string, run: () => Promise<T>): Promise<T> {
  const active = spinner();
  active.start(message);
  try {
    const result = await run();
    active.clear();
    return result;
  } catch (error) {
    active.error(message);
    throw error;
  }
}

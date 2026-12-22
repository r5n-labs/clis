import {
  Cancel,
  cancel,
  color,
  confirm,
  Exit,
  FAILURE_EXIT_CODE,
  intro,
  log,
  note,
  outro,
  UsageError,
} from "@r5n/cli-core";
import type { UserAgent } from "../services/hooks/user-hooks";
import { parseAgents } from "../services/install/answers";
import { CHANGED_ACTIONS } from "../services/install/planner";
import type { InstallCheck } from "../services/install/types";
import {
  executeUserInstall,
  planUserInstall,
  USER_INSTALL_COMMAND,
  type UserExecution,
  type UserPlan,
  type UserRow,
  userInstallation,
  userPlanDrift,
  userSelfCheck,
} from "../services/install/user-install";
import {
  manifestAction,
  USER_MANIFEST_SCHEMA,
  type UserManifest,
  userManifestPath,
  writeUserManifest,
} from "../services/install/user-manifest";
import { userHome } from "../services/integrations/user-paths";
import type { InstallContext } from "./install-args";
import { checksText, warningText } from "./install-render";
import {
  renderUserReport,
  type UserInstallReport,
  userPlanText,
  userSummaryText,
  userUndoLines,
} from "./install-user-render";
import { requireOutsideRun } from "./shared";

const NOTE_FORMAT = { format: (line: string) => line };
const CODEX: UserAgent = "codex";
const PROJECT_FLAGS: readonly (readonly [keyof InstallContext["args"], string])[] = [
  ["gitHooks", "--git-hooks"],
  ["pack", "--pack"],
  ["runSetup", "--run-setup"],
  ["signing", "--signing"],
  ["taskAgent", "--task-agent"],
  ["taskModel", "--task-model"],
  ["reviewAgent", "--review-agent"],
  ["reviewModel", "--review-model"],
];
const CODEX_REVIEW =
  "Open Codex and review ari's session start hook in /hooks: Codex skips a new or changed hook until you trust it there";
const PROJECTS_NOTE =
  "ari's session start speaks only in repositories that hold .ari/; run 'ari install' in a repository to set it up there";

type Options = { check: boolean; dryRun: boolean; visual: boolean };
type Manifest = UserInstallReport["manifest"];

export async function runUserInstall(ctx: InstallContext): Promise<number> {
  requireUserFlags(ctx.args);
  const check = ctx.args.check === true;
  const dryRun = ctx.args.dryRun === true || check;
  const yes = ctx.args.yes === true;
  const visual = ctx.interactive;
  if (!dryRun) requireAttended(visual, yes);
  const agents = ctx.args.agent === undefined ? undefined : parseAgents(ctx.args.agent, "install");
  if (visual) intro(`${color.bold(USER_INSTALL_COMMAND)}  ${color.dim(`Ariadne ${ctx.cli.version ?? ""}`)}`);
  const plan = planUserInstall({ agents, hooksOnly: ctx.args.hooks === true });
  const preview = executeUserInstall(plan, "preview");
  if (visual) showPlan(plan, preview);
  const changes = preview.rows.some((row) => CHANGED_ACTIONS.has(row.action));
  const options: Options = { check, dryRun, visual };
  const version = ctx.cli.version ?? "";
  if (preview.failed || dryRun) {
    const shown = { ...preview, rows: preview.rows.map(dryRun ? planned : notWritten) };
    const manifest = plannedManifest(shown, changes, version);
    const checks = check && !preview.failed ? previewChecks(plan, preview.rows, manifest) : [];
    return finish(ctx, plan, shown, { checks, manifest }, options);
  }
  if (changes && visual && !yes) await withCancel(() => approve());
  const applied = changes ? executeUserInstall(plan, "apply") : { ...preview, files: [] };
  const checks = applied.failed ? [] : userSelfCheck(applied.rows);
  return finish(ctx, plan, applied, { checks, manifest: writtenManifest(applied, version) }, options);
}

function requireUserFlags(flags: InstallContext["args"]): void {
  const given = PROJECT_FLAGS.find(([key]) => flags[key] !== undefined && flags[key] !== false);
  if (given === undefined) return;
  throw new UsageError(
    `${given[1]} belongs to a repository and cannot go with --scope user`,
    `Leave ${given[1]} out of '${USER_INSTALL_COMMAND}', or run 'ari install' in the repository`,
    { tag: "InstallScopeConflict" },
  );
}

function requireAttended(visual: boolean, yes: boolean): void {
  requireOutsideRun(USER_INSTALL_COMMAND);
  if (process.stdin.isTTY !== true || process.stdout.isTTY !== true) {
    throw new Exit(
      `'${USER_INSTALL_COMMAND}' changes files in your home directory, so it writes only from a terminal: stdin and stdout must both be terminals`,
      `Run '${USER_INSTALL_COMMAND}' in a terminal; add --dry-run to see the plan without writing`,
      FAILURE_EXIT_CODE,
      { tag: "UserScopeNeedsTerminal" },
    );
  }
  if (visual || yes) return;
  throw new UsageError(
    `'${USER_INSTALL_COMMAND} --json' cannot ask before it writes`,
    "Add --yes to write, or --dry-run to see the plan",
  );
}

function planned(row: UserRow): UserRow {
  return { ...row, undo: null };
}

function notWritten(row: UserRow): UserRow {
  return CHANGED_ACTIONS.has(row.action) ? { ...row, action: "pending", undo: null } : row;
}

function previewChecks(plan: UserPlan, rows: readonly UserRow[], manifest: Manifest): InstallCheck[] {
  const checks = userSelfCheck(rows.filter((row) => row.action === "unchanged"));
  const drift = userPlanDrift(plan, rows, manifest.action === "unchanged" ? [] : [manifest.file]);
  return drift === null ? checks : [drift, ...checks];
}

function finish(
  ctx: InstallContext,
  plan: UserPlan,
  execution: UserExecution,
  outcome: { checks: InstallCheck[]; manifest: Manifest },
  options: Options,
): number {
  const { checks, manifest } = outcome;
  const changed = execution.rows.some((row) => CHANGED_ACTIONS.has(row.action));
  const upToDate = !execution.failed && !changed && manifest.action === "unchanged";
  const failed = execution.failed || checks.some((check) => !check.ok) || (options.check && !upToDate);
  const report: UserInstallReport = {
    agents: plan.agents,
    check: options.check,
    checks,
    dryRun: options.dryRun,
    files: options.dryRun ? execution.files : [],
    home: userHome(),
    manifest,
    next: execution.failed ? [] : nextSteps(execution.rows),
    ok: !failed,
    scope: "user",
    targets: execution.rows,
    upToDate,
    warnings: plan.warnings,
  };
  if (options.visual) closing(report);
  ctx.output.result(report, options.visual ? undefined : renderUserReport);
  return failed ? FAILURE_EXIT_CODE : 0;
}

function plannedManifest(execution: UserExecution, changes: boolean, version: string): Manifest {
  const file = userManifestPath();
  if (execution.failed || changes) return { action: "pending", file };
  const action = manifestAction(currentManifest(version));
  return { action: action === "unchanged" ? action : "pending", file };
}

function writtenManifest(execution: UserExecution, version: string): Manifest {
  const file = userManifestPath();
  if (execution.failed) return { action: "pending", file };
  return { action: writeUserManifest(currentManifest(version), new Date()), file };
}

function currentManifest(version: string): Omit<UserManifest, "installedAt"> {
  return { ...userInstallation(), ariVersion: version, schema: USER_MANIFEST_SCHEMA };
}

function nextSteps(rows: readonly UserRow[]): string[] {
  const codex = rows.some((row) => row.agent === CODEX && row.kind === "hooks" && CHANGED_ACTIONS.has(row.action));
  return [...(codex ? [CODEX_REVIEW] : []), PROJECTS_NOTE];
}

function showPlan(plan: UserPlan, preview: UserExecution): void {
  for (const warning of plan.warnings) log.warn(warningText(warning.message, warning.fix));
  note(userPlanText(preview.rows), "Plan", NOTE_FORMAT);
}

function closing(report: UserInstallReport): void {
  const failure = report.targets.find((row) => row.action === "failed");
  if (failure !== undefined) {
    log.error(warningText(`${failure.file}: ${failure.reason ?? ""}`, failure.hint ?? ""));
    const written = !report.dryRun && report.targets.some((row) => CHANGED_ACTIONS.has(row.action));
    outro(written ? `Stopped; run '${USER_INSTALL_COMMAND}' again to finish` : "Nothing was written");
    return;
  }
  if (report.checks.length > 0) note(checksText(report.checks), "Checks", NOTE_FORMAT);
  if (report.check) {
    outro(report.ok ? "Up to date: nothing would change and every check passed" : "Not up to date, or a check failed");
    return;
  }
  if (report.dryRun) {
    outro("Dry run: nothing was written");
    return;
  }
  note(userSummaryText(report), report.ok ? "Done" : "Done, with problems", NOTE_FORMAT);
  const undo = userUndoLines(report);
  if (undo.length > 0) note(undo.join("\n"), "To undo", NOTE_FORMAT);
  outro(
    report.ok ? "ari is set up for your agents" : `Fix the failed checks, then run '${USER_INSTALL_COMMAND}' again`,
  );
}

async function approve(): Promise<void> {
  if (await confirm({ initialValue: true, message: "Write these changes?" })) return;
  throw new Cancel();
}

async function withCancel<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Cancel) cancel("Cancelled, nothing changed");
    throw error;
  }
}

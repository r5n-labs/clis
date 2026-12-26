import {
  args,
  Cancel,
  type CommandContext,
  cancel,
  color,
  confirm,
  FAILURE_EXIT_CODE,
  intro,
  note,
  outro,
  UsageError,
} from "@r5n/cli-core";
import { type AriadneState, defineCommand } from "../define-command";
import { parseAgents } from "../services/install/answers";
import { INSTALL_AGENT_NAMES } from "../services/install/planner";
import { requireScope } from "../services/integrations/scope";
import { executeUninstall } from "../services/uninstall/execute";
import { keptByUninstall } from "../services/uninstall/kept";
import { planUninstall, requireScopeFits, uninstallBases } from "../services/uninstall/plan";
import type { UninstallKind, UninstallRow, UninstallSelection } from "../services/uninstall/types";
import { disallowAgents } from "./install-presence";
import { projectRoot, requireOutsideRun, requireTerminal } from "./shared";
import { countsText, keptText, planText, renderUninstall, type UninstallReport } from "./uninstall-render";

const NOTE_FORMAT = { format: (line: string) => line };
const USER_UNINSTALL_COMMAND = "ari uninstall --scope user";

const uninstallArgs = args({
  agent: { description: `Only these agents, comma-separated: ${INSTALL_AGENT_NAMES.join(", ")}`, type: "string" },
  dryRun: { alias: "d", description: "Show what would be removed and write nothing", type: "boolean" },
  gitHooks: { description: "Remove the pre-commit and pre-push git hooks", type: "boolean" },
  hooks: {
    description: "Remove each agent's hooks, and the auto memory setting ari added for Claude Code",
    type: "boolean",
  },
  mcp: { description: "Remove the MCP server entries that ari 0.7 registered", type: "boolean" },
  presence: {
    description: "Undo 'ari install --presence': agents may no longer start the approval dialog; takes no other option",
    type: "boolean",
  },
  scope: {
    description:
      "Where to remove from: project (default), or user, your home directory, which holds ari's user hooks and guidance and what ari 0.7 put there",
    type: "string",
  },
  skills: {
    description: "Remove the skills that ari 0.7 installed, and at user scope ari's own skill",
    type: "boolean",
  },
  yes: { alias: "y", description: "Remove without asking", type: "boolean" },
});

export const uninstall = defineCommand({
  args: uninstallArgs,
  description:
    "Remove what 'ari install' put here, agent and git hooks, and the MCP server entries and skills of ari 0.7, giving every file back as it was",
  examples: [
    "ari uninstall --dry-run",
    "ari uninstall --yes",
    "ari uninstall --agent claude --yes",
    "ari uninstall --mcp --skills --scope user --yes",
    "ari uninstall --scope user --dry-run",
    "ari uninstall --presence",
  ],
  json: true,
  name: "uninstall",
  tier: "advanced",
  prompts: true,
  run: async (ctx) => runUninstall(ctx),
});

type UninstallContext = CommandContext<AriadneState, typeof uninstallArgs>;

async function runUninstall(ctx: UninstallContext): Promise<number> {
  if (ctx.args.presence === true) {
    disallowAgents(ctx.output, ctx.args);
    return 0;
  }
  requireOutsideRun("ari uninstall");
  const selection = selectionOf(ctx.args);
  const dryRun = ctx.args.dryRun === true;
  const yes = ctx.args.yes === true;
  if (selection.scope === "user" && !dryRun) requireTerminal(USER_UNINSTALL_COMMAND, "remove", "removing");
  if (!ctx.interactive && !yes && !dryRun) throw cannotAsk();
  const visual = ctx.interactive;
  const root = selection.scope === "project" ? await projectRoot() : null;
  const bases = await uninstallBases(root, selection.scope);
  if (visual) intro(`${color.bold("ari uninstall")}  ${color.dim(`Ariadne ${ctx.cli.version ?? ""}`)}`);
  const plan = await planUninstall(root, selection, bases);
  const preview = await executeUninstall(root, plan, bases, "preview");
  if (visual && preview.length > 0) note(planText(preview), "Plan", NOTE_FORMAT);
  const changes = preview.some((row) => row.action === "removed" || row.action === "restored");
  if (dryRun) return finish(ctx, root, selection, preview, { dryRun, visual });
  if (changes && visual && !yes) await withCancel(() => approve());
  const rows = await executeUninstall(root, plan, bases, "apply");
  return finish(ctx, root, selection, rows, { dryRun: false, visual });
}

function finish(
  ctx: UninstallContext,
  root: string | null,
  selection: UninstallSelection,
  rows: UninstallRow[],
  options: { dryRun: boolean; visual: boolean },
): number {
  const failed = rows.some((row) => row.action === "failed");
  const report: UninstallReport = {
    dryRun: options.dryRun,
    kept: [...keptByUninstall(selection.scope)],
    ok: !failed,
    root,
    scope: selection.scope,
    targets: rows,
  };
  if (options.visual) closing(report);
  ctx.output.result(report, options.visual ? undefined : renderUninstall);
  return failed ? FAILURE_EXIT_CODE : 0;
}

function closing(report: UninstallReport): void {
  if (report.targets.length === 0) {
    outro("Nothing to remove");
    return;
  }
  if (report.dryRun) {
    outro("Dry run: nothing was written");
    return;
  }
  note(countsText(report.targets), report.ok ? "Done" : "Done, with problems", NOTE_FORMAT);
  note(keptText(report.kept), "Kept", NOTE_FORMAT);
  outro(report.ok ? "ari is out of this setup" : "Fix the failed rows, then run 'ari uninstall' again");
}

async function approve(): Promise<void> {
  if (await confirm({ initialValue: true, message: "Remove these?" })) return;
  throw new Cancel();
}

async function withCancel(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Cancel) cancel("Cancelled, nothing changed");
    throw error;
  }
}

function selectionOf(flags: UninstallContext["args"]): UninstallSelection {
  const selection: UninstallSelection = {
    agents: flags.agent === undefined ? undefined : parseAgents(flags.agent, "uninstall"),
    kinds: kindsOf(flags),
    scope: requireScope(flags.scope),
  };
  requireScopeFits(selection);
  return selection;
}

function kindsOf(flags: UninstallContext["args"]): Set<UninstallKind> | undefined {
  const chosen: [boolean | undefined, UninstallKind][] = [
    [flags.hooks, "hooks"],
    [flags.mcp, "mcp"],
    [flags.skills, "skill"],
    [flags.skills, "user-skill"],
    [flags.gitHooks, "git"],
  ];
  const kinds = new Set(chosen.flatMap(([flag, kind]) => (flag === true ? [kind] : [])));
  return kinds.size === 0 ? undefined : kinds;
}

function cannotAsk(): UsageError {
  return new UsageError(
    "ari uninstall needs --yes or --dry-run when it cannot ask",
    "Run 'ari uninstall --dry-run' to see what it would remove, then 'ari uninstall --yes'",
  );
}

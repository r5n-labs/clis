import {
  args,
  Cancel,
  type CommandContext,
  cancel,
  color,
  confirm,
  intro,
  note,
  outro,
  UsageError,
} from "@r5n/cli-core";
import { type AriadneState, defineCommand } from "../define-command";
import { INSTALL_AGENT_NAMES, isInstallAgent } from "../services/install/planner";
import type { InstallAgent } from "../services/install/types";
import { requireScope } from "../services/integrations/scope";
import { executeUninstall } from "../services/uninstall/execute";
import { keptByUninstall } from "../services/uninstall/kept";
import { planUninstall, requireScopeFits, uninstallBases } from "../services/uninstall/plan";
import type { UninstallKind, UninstallRow, UninstallSelection } from "../services/uninstall/types";
import { commaList, projectRoot } from "./shared";
import { countsText, keptText, planText, renderUninstall, type UninstallReport } from "./uninstall-render";

const FAILURE_EXIT_CODE = 1;
const NOTE_FORMAT = { format: (line: string) => line };

const uninstallArgs = args({
  agent: { description: `Only these agents, comma-separated: ${INSTALL_AGENT_NAMES.join(", ")}`, type: "string" },
  dryRun: { alias: "d", description: "Show what would be removed and write nothing", type: "boolean" },
  gitHooks: { description: "Remove the pre-commit and pre-push git hooks", type: "boolean" },
  hooks: { description: "Remove each agent's hooks", type: "boolean" },
  mcp: { description: "Remove ari's MCP server from each agent", type: "boolean" },
  scope: {
    description: "Where MCP servers and skills were installed: project or user (default: project)",
    type: "string",
  },
  skills: { description: "Remove the ariadne skill from each agent", type: "boolean" },
  yes: { alias: "y", description: "Remove without asking", type: "boolean" },
});

export const uninstall = defineCommand({
  args: uninstallArgs,
  description:
    "Remove what 'ari install' put here: agent hooks, MCP server, skill and git hooks, giving every file back as it was",
  examples: [
    "ari uninstall --dry-run",
    "ari uninstall --yes",
    "ari uninstall --agent claude --yes",
    "ari uninstall --mcp --scope user --yes",
  ],
  json: true,
  name: "uninstall",
  prompts: true,
  run: async (ctx) => runUninstall(ctx),
});

type UninstallContext = CommandContext<AriadneState, typeof uninstallArgs>;

async function runUninstall(ctx: UninstallContext): Promise<number> {
  const selection = selectionOf(ctx.args);
  const dryRun = ctx.args.dryRun === true;
  const yes = ctx.args.yes === true;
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
  const kinds = new Set<UninstallKind>([
    ...(flags.hooks === true ? (["hooks"] as const) : []),
    ...(flags.mcp === true ? (["mcp"] as const) : []),
    ...(flags.skills === true ? (["skill"] as const) : []),
    ...(flags.gitHooks === true ? (["git"] as const) : []),
  ]);
  const selection: UninstallSelection = {
    agents: flags.agent === undefined ? undefined : agentsOf(flags.agent),
    kinds: kinds.size === 0 ? undefined : kinds,
    scope: requireScope(flags.scope),
  };
  requireScopeFits(selection);
  return selection;
}

function agentsOf(value: string): InstallAgent[] {
  const names = [...new Set(commaList(value))];
  if (names.length === 0) {
    throw new UsageError("--agent needs at least one agent", `Choose from: ${INSTALL_AGENT_NAMES.join(", ")}`);
  }
  return names.map((name) => {
    if (isInstallAgent(name)) return name;
    throw new UsageError(`ari uninstall has no agent "${name}"`, `Choose from: ${INSTALL_AGENT_NAMES.join(", ")}`);
  });
}

function cannotAsk(): UsageError {
  return new UsageError(
    "ari uninstall needs --yes or --dry-run when it cannot ask",
    "Run 'ari uninstall --dry-run' to see what it would remove, then 'ari uninstall --yes'",
  );
}

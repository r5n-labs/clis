import { args, color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import type { RunnerInfo } from "../../providers";
import { createProvider } from "../../providers";
import {
  compareFleet,
  comparisonLines,
  connectFleet,
  isStale,
  type ScopeDocument,
  scopeDocument,
} from "../../reconcile";

export type StatusRunner = { id: string; name: string; pid?: number; status: RunnerInfo["status"] };

export type StatusResult = {
  github?: { scopes: ScopeDocument[]; stale: number; unreadableHomes: string[] };
  profiles: { name: string; runners: StatusRunner[]; url: string }[];
  running: number;
  total: number;
};

const STATUS_COLORS: Record<string, (text: string) => string> = {
  registered: color.yellow,
  running: color.green,
  stopped: color.red,
  unknown: color.dim,
};

export const legacyStatus = defineCommand({
  name: "status",
  description: "Show status across profiles",
  args: args({
    github: {
      alias: "g",
      default: false,
      description: "Compare with the runners registered on GitHub",
      type: "boolean",
    },
  }),
  json: true,
  examples: ["hydra legacy status", "hydra legacy status --github --json"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const profiles = Object.entries(ctx.config.get("profiles"));
    if (profiles.length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const entries = ctx.config.get("runners") ?? [];
    const result: StatusResult = { profiles: [], running: 0, total: 0 };
    const lines: string[] = [];

    for (const [name, profile] of profiles) {
      const statuses = await createProvider(profile, ctx.config).list();
      const ids = new Set(entries.filter((entry) => entry.profile === name).map((entry) => entry.id));
      const runners = statuses
        .filter((runner) => ids.has(runner.id))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      if (lines.length > 0) lines.push("");
      lines.push(`${color.bold(name)} ${color.dim(profile.url)}`, ...runnerLines(runners));
      result.profiles.push({
        name,
        runners: runners.map(({ id, name, pid, status }) => ({ id, name, status, ...(pid ? { pid } : {}) })),
        url: profile.url,
      });
      result.total += runners.length;
      result.running += runners.filter((runner) => runner.status === "running").length;
    }

    lines.push("", color.dim(`${result.total} runner(s) total, ${result.running} running`));
    log.info(lines.join("\n"));

    if (ctx.args.github) result.github = await printGitHubComparison(ctx.config);
    ctx.output.result(result);
  },
});

async function printGitHubComparison(config: Parameters<typeof connectFleet>[0]): Promise<StatusResult["github"]> {
  const { scopes, unreadableHomes } = await compareFleet(config, connectFleet(config));
  if (scopes.length === 0) {
    log.info(color.dim("No GitHub profiles to compare."));
    return { scopes: [], stale: 0, unreadableHomes };
  }

  const lines = scopes.flatMap((scope, index) => [...(index > 0 ? [""] : []), ...comparisonLines(scope)]);
  const stale = scopes.flatMap((scope) => scope.rows.filter(isStale)).length;
  if (stale > 0) {
    lines.push(
      "",
      color.yellow(`Run ${color.green("hydra legacy reconcile --dry-run")} to review ${stale} stale registration(s).`),
    );
  }
  log.info(lines.join("\n"));
  for (const path of unreadableHomes) log.warn(color.yellow(`Cannot read the runner records of ${path}`));
  return { scopes: scopes.map(scopeDocument), stale, unreadableHomes };
}

function runnerLines(runners: RunnerInfo[]): string[] {
  if (runners.length === 0) return [color.dim("  No runners.")];
  return runners.map((runner) => {
    const statusColor = STATUS_COLORS[runner.status] ?? color.dim;
    const pid = runner.pid ? color.dim(` (pid: ${runner.pid})`) : "";
    return `  ${statusColor("●")} ${runner.name} ${statusColor(runner.status)}${pid}`;
  });
}

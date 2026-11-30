import { args, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import type { RunnerInfo } from "../../providers";
import { createProvider } from "../../providers";
import { compareFleet, comparisonLines, connectFleet, isStale } from "../../reconcile";
import type { Profile } from "../../types";

const statusArgs = args({
  github: { alias: "g", default: false, description: "Compare with the runners registered on GitHub", type: "boolean" },
});

type StatusCtx = Ctx<typeof statusArgs>;

const STATUS_COLORS: Record<string, (text: string) => string> = {
  registered: color.yellow,
  running: color.green,
  stopped: color.red,
  unknown: color.dim,
};

export class LegacyStatusCommand extends BaseCommand {
  name = "status";
  description = "Show status across profiles";
  args = statusArgs;

  async execute(ctx: StatusCtx) {
    warnProfilesDeprecated();
    validateKnownArgs(ctx.args, statusArgs, "Run 'hydra legacy status --help' for supported options");
    const profiles = ctx.config.get("profiles");
    const profileNames = Object.keys(profiles);

    if (profileNames.length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const entries = ctx.config.get("runners") ?? [];
    let totalRunners = 0;
    let totalRunning = 0;

    const lines: string[] = [];

    for (const name of profileNames) {
      const profile = profiles[name] as Profile;
      const provider = createProvider(profile, ctx.config);
      const statuses = await provider.list();

      if (lines.length > 0) lines.push("");

      lines.push(`${color.bold(name)} ${color.dim(profile.url)}`);

      const profileRunnerIds = new Set(entries.filter((e) => e.profile === name).map((e) => e.id));
      const runners = statuses
        .filter((r) => profileRunnerIds.has(r.id))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      this.formatRunners(runners, lines);
      totalRunners += runners.length;
      totalRunning += runners.filter((r) => r.status === "running").length;
    }

    lines.push("");
    lines.push(color.dim(`${totalRunners} runner(s) total, ${totalRunning} running`));
    log.info(lines.join("\n"));

    if (ctx.args.github) await this.printGitHubComparison(ctx);
  }

  private async printGitHubComparison(ctx: StatusCtx) {
    const { scopes, unreadableHomes } = await compareFleet(ctx.config, connectFleet(ctx.config));
    if (scopes.length === 0) {
      log.info(color.dim("No GitHub profiles to compare."));
      return;
    }

    const lines = scopes.flatMap((scope, index) => [...(index > 0 ? [""] : []), ...comparisonLines(scope)]);
    const stale = scopes.flatMap((scope) => scope.rows.filter(isStale)).length;
    if (stale > 0) {
      lines.push(
        "",
        color.yellow(
          `Run ${color.green("hydra legacy reconcile --dry-run")} to review ${stale} stale registration(s).`,
        ),
      );
    }
    log.info(lines.join("\n"));
    for (const path of unreadableHomes) log.warn(color.yellow(`Cannot read the runner records of ${path}`));
  }

  private formatRunners(runners: RunnerInfo[], lines: string[]) {
    if (runners.length === 0) {
      lines.push(color.dim("  No runners."));
      return;
    }

    for (const runner of runners) {
      const statusColor = STATUS_COLORS[runner.status] ?? color.dim;
      const pid = runner.pid ? color.dim(` (pid: ${runner.pid})`) : "";
      lines.push(`  ${statusColor("●")} ${runner.name} ${statusColor(runner.status)}${pid}`);
    }
  }
}

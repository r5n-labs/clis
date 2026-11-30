import { type ConfigManager, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../base-command";
import { configuredSinks } from "../config/alerts";
import { configFailure } from "../config/load";
import { API_URL_ENV, describeCredentials, privateKeyProblem, resolveApiUrl } from "../github";
import { findOtherHomes, HOME_ENV, HOME_FLAG, homeOf, type OtherHome } from "../home";
import type { JobHookState, RunnerInfo } from "../providers";
import {
  createProvider,
  hostLookupAvailable,
  inspectJobHooks,
  listDnsServers,
  lookupHost,
  resolveJobHooks,
} from "../providers";
import type { CredentialsConfig, DnsHookConfig, HydraConfig, JobHooksConfig, Profile, RunnerEntry } from "../types";
import { alertLines, NO_SINK_HINT } from "./alerts/report";
import { checkToolchain, toolchainFailure } from "./toolchain/format";

type DoctorCtx = Ctx;

const HOOK_STATE_LABELS: Record<JobHookState, { paint: (text: string) => string; text: string }> = {
  configured: { paint: color.green, text: "configured" },
  foreign: { paint: color.yellow, text: "set to another script" },
  missing: { paint: color.yellow, text: "missing" },
  off: { paint: color.dim, text: "off" },
  outdated: { paint: color.yellow, text: "outdated" },
};

const NEEDS_UPDATE: ReadonlySet<JobHookState> = new Set(["missing", "outdated"]);

export class DoctorCommand extends BaseCommand {
  name = "doctor";
  description = "Check the home, credentials, alert sinks and host toolchain, and each 0.x runner's DNS and job hooks";

  async execute(ctx: DoctorCtx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra doctor --help' for supported options");
    const home = homeOf(ctx.config);
    const otherHomes = findOtherHomes(home, process.cwd(), process.env);
    const failure = configFailure(ctx.config);
    const credentials = failure ? [] : await this.credentialLines(ctx.config.get("credentials"));
    const pools = failure ? false : Object.keys(ctx.config.get("pools") ?? {}).length > 0;
    const alerts = failure
      ? []
      : alertLines(ctx.config.get("alerts"), { env: process.env, home, now: Date.now(), pools });
    const toolchain = await checkToolchain();
    log.info([...this.homeLines(home, otherHomes), ...credentials, ...alerts, ...toolchain.lines].join("\n"));
    if (failure) throw failure;
    if (pools && configuredSinks(ctx.config.get("alerts")).length === 0) {
      throw new Exit("Pools need an alert sink", NO_SINK_HINT);
    }
    if (toolchain.findings.length > 0) {
      throw new Exit(toolchainFailure(toolchain.findings), "Fix each path above, then run hydra toolchain verify");
    }
    const profiles = ctx.config.get("profiles");

    if (Object.keys(profiles).length === 0) {
      if (pools) return;
      throw new Exit(
        "No pools configured",
        otherHomes.length > 0
          ? `Run hydra pool add, or pass ${HOME_FLAG} with one of the homes above`
          : "Run hydra pool add to add a pool",
      );
    }

    const entries = ctx.config.get("runners") ?? [];
    const servers = await listDnsServers();
    const lines = [`${color.bold("DNS servers")} ${servers.length > 0 ? servers.join(", ") : color.dim("unknown")}`];
    let needsUpdate = false;
    let needsRestart = false;

    for (const [name, profile] of Object.entries(profiles)) {
      const hooks = resolveJobHooks(profile.jobHooks);
      lines.push("", `${color.bold(name)} ${color.dim(profile.url)}`);
      lines.push(...(await this.dnsLines(hooks.dns)));
      lines.push(this.cleanupLine(hooks));

      const report = await this.runnerLines(
        ctx.config,
        profile,
        hooks,
        entries.filter((entry) => entry.profile === name),
      );
      lines.push(...report.lines);
      needsUpdate ||= report.needsUpdate;
      needsRestart ||= report.needsRestart;
    }

    if (needsUpdate) {
      lines.push("", color.yellow(`Run ${color.green("hydra legacy update")} to write the missing hooks.`));
    }
    if (needsRestart) {
      lines.push(
        "",
        color.yellow(
          `Restart runners marked "restart" once they are idle: hydra legacy halt <profile> && hydra legacy start <profile>`,
        ),
      );
    }
    log.info(lines.join("\n"));
  }

  private homeLines(home: string, others: OtherHome[]): string[] {
    const lines = [`${color.bold("Home")} ${home}`];
    if (others.length === 0) return lines;

    lines.push(color.yellow("Other Hydra homes, not used by this run:"));
    for (const other of others) {
      const detail = other.counts
        ? `${plural(other.counts.profiles, "profile")}, ${plural(other.counts.runners, "runner")}`
        : "unreadable config";
      lines.push(`  ${other.path}  ${color.dim(detail)}`);
    }
    lines.push(color.dim(`  Manage one with ${HOME_FLAG} <path> or ${HOME_ENV}=<path>`));
    return lines;
  }

  private async dnsLines(dns: DnsHookConfig): Promise<string[]> {
    const lines = [`  DNS wait: ${dns.enabled ? `on, up to ${dns.timeoutSeconds} s` : color.dim("off")}`];
    if (!hostLookupAvailable()) return [...lines, color.yellow("    No dscacheutil or getent to look hosts up with")];

    for (const host of dns.hosts) {
      const lookup = await lookupHost(host);
      lines.push(
        lookup.addresses.length > 0
          ? `    ${color.green("✓")} ${host} ${color.dim(`${lookup.durationMs} ms · ${lookup.addresses.join(", ")}`)}`
          : `    ${color.red("✗")} ${host} ${color.red(`no address after ${lookup.durationMs} ms`)}`,
      );
    }

    return lines;
  }

  private cleanupLine(hooks: JobHooksConfig): string {
    const { enabled, keepToolCache } = hooks.workspaceCleanup;
    const detail = keepToolCache ? "keeps _tool" : "empties _tool";
    return `  Workspace cleanup: ${enabled ? `on, ${detail}` : color.dim("off")}`;
  }

  private async credentialLines(settings: CredentialsConfig | undefined): Promise<string[]> {
    const lines = [`${color.bold("GitHub credentials")} ${describeCredentials(settings)}`, ...this.apiRootLines()];
    if (settings?.mode !== "app") return lines;
    const problem = await privateKeyProblem(settings.privateKeyPath);
    return problem ? [...lines, color.yellow(`  The private key ${problem}`)] : lines;
  }

  private apiRootLines(): string[] {
    if (!process.env[API_URL_ENV]) return [];
    try {
      const source = color.dim(`(from ${API_URL_ENV}; Hydra sends its tokens there)`);
      return [`${color.bold("GitHub API")} ${resolveApiUrl(process.env)} ${source}`];
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      return [color.yellow(`  ${error.message}`), ...(error.hint ? [color.dim(`  ${error.hint}`)] : [])];
    }
  }

  private async runnerLines(
    config: ConfigManager<HydraConfig>,
    profile: Profile,
    hooks: JobHooksConfig,
    entries: RunnerEntry[],
  ) {
    if (entries.length === 0) return { lines: [color.dim("  No runners.")], needsRestart: false, needsUpdate: false };

    const statuses = new Map((await createProvider(profile, config).list()).map((runner) => [runner.id, runner]));
    const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const lines: string[] = [];
    let needsRestart = false;
    let needsUpdate = false;

    for (const entry of sorted) {
      const status = statuses.get(entry.id);
      const { envModifiedAt, states } = await inspectJobHooks(entry.directory, hooks);
      const restart = this.loadedBefore(status, envModifiedAt);
      needsRestart ||= restart;
      needsUpdate ||= NEEDS_UPDATE.has(states.started) || NEEDS_UPDATE.has(states.completed);

      lines.push(
        [
          `  ${entry.id}`,
          color.dim(status?.status ?? "unknown"),
          `DNS wait ${this.stateLabel(states.started)}`,
          `cleanup ${this.stateLabel(states.completed)}`,
          restart ? color.yellow("restart") : "",
        ]
          .filter(Boolean)
          .join("  "),
      );
    }

    return { lines, needsRestart, needsUpdate };
  }

  private stateLabel(state: JobHookState): string {
    const { paint, text } = HOOK_STATE_LABELS[state];
    return paint(text);
  }

  private loadedBefore(status: RunnerInfo | undefined, envModifiedAt: Date | null): boolean {
    if (status?.status !== "running" || !status.startedAt || !envModifiedAt) return false;
    return envModifiedAt > status.startedAt;
  }
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

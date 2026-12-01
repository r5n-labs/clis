import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ConfigManager, color, Exit, log } from "@r5n/cli-core";
import { configuredSinks } from "../config/alerts";
import { configFailure } from "../config/load";
import { defineCommand } from "../define-command";
import { API_URL_ENV, describeCredentials, privateKeyProblem, resolveApiUrl } from "../github";
import { findOtherHomes, HOME_FLAG, homeOf } from "../home";
import type { RunnerInfo } from "../providers";
import {
  createProvider,
  hostLookupAvailable,
  inspectJobHooks,
  listDnsServers,
  lookupHosts,
  RUNNER_FILE,
  resolveJobHooks,
} from "../providers";
import type { CredentialsConfig, HydraConfig, JobHooksConfig, Profile, RunnerEntry } from "../types";
import { alertLines, NO_SINK_HINT } from "./alerts/report";
import {
  type DoctorCheck,
  type DoctorProfile,
  type DoctorReport,
  type DoctorRunner,
  homeLines,
  profileChecks,
  renderProfiles,
} from "./doctor-report";
import { checkToolchain, toolchainFailure } from "./toolchain/format";

const PROBLEMS_EXIT_CODE = 1;
const SUCCESS_EXIT_CODE = 0;

export const doctor = defineCommand({
  name: "doctor",
  description:
    "Check the home, credentials, alert sinks and host toolchain, and each 0.x runner's DNS and job hooks; exits 1 when a check fails",
  json: true,
  examples: ["hydra doctor", "hydra doctor --json"],
  run: async (ctx) => {
    const home = homeOf(ctx.config);
    const otherHomes = findOtherHomes(home, process.cwd(), process.env);
    const failure = configFailure(ctx.config);
    const checks: DoctorCheck[] = otherHomes.map((other) => ({
      detail: `another Hydra home exists at ${other.path}`,
      id: `home:${other.path}`,
      status: "warn",
    }));
    const credentials = failure ? [] : await credentialLines(ctx.config.get("credentials"), checks);
    const pools = failure ? false : Object.keys(ctx.config.get("pools") ?? {}).length > 0;
    const alerts = failure
      ? []
      : alertLines(ctx.config.get("alerts"), { env: process.env, home, now: Date.now(), pools });
    const toolchain = await checkToolchain();
    log.info([...homeLines(home, otherHomes), ...credentials, ...alerts, ...toolchain.lines].join("\n"));
    if (failure) throw failure;
    if (pools && configuredSinks(ctx.config.get("alerts")).length === 0) {
      throw new Exit("Pools need an alert sink", NO_SINK_HINT);
    }
    if (toolchain.findings.length > 0) {
      throw new Exit(toolchainFailure(toolchain.findings), "Fix each path above, then run hydra toolchain verify");
    }

    const profiles = Object.entries(ctx.config.get("profiles"));
    if (profiles.length === 0) {
      if (!pools) {
        throw new Exit(
          "No pools configured",
          otherHomes.length > 0
            ? `Run hydra pool add, or pass ${HOME_FLAG} with one of the homes above`
            : "Run hydra pool add to add a pool",
        );
      }
      const report: DoctorReport = { checks, home, ok: passed(checks), profiles: [] };
      ctx.output.result(report);
      return finish(checks);
    }

    const hooks = new Map(profiles.map(([name, profile]) => [name, resolveJobHooks(profile.jobHooks)]));
    const hosts = [...hooks.values()].flatMap((resolved) => resolved.dns.hosts);
    const canLookUp = hostLookupAvailable();
    if (!canLookUp) {
      checks.push({ detail: "no dscacheutil or getent to look hosts up with", id: "dns", status: "warn" });
    }
    const [dnsServers, lookups] = await Promise.all([
      listDnsServers(),
      canLookUp ? lookupHosts(hosts) : Promise.resolve(undefined),
    ]);

    const entries = ctx.config.get("runners") ?? [];
    const reported: DoctorProfile[] = [];
    for (const [name, profile] of profiles) {
      const resolved = hooks.get(name) as JobHooksConfig;
      const own = entries.filter((entry) => entry.profile === name);
      reported.push({
        dns: {
          enabled: resolved.dns.enabled,
          lookups: lookups ? resolved.dns.hosts.flatMap((host) => lookups.get(host) ?? []) : undefined,
          timeoutSeconds: resolved.dns.timeoutSeconds,
        },
        name,
        runners: await runnerReports(ctx.config, profile, resolved, own),
        url: profile.url,
        workspaceCleanup: resolved.workspaceCleanup,
      });
    }

    checks.push(...reported.flatMap(profileChecks));
    const report: DoctorReport = { checks, dnsServers, home, ok: passed(checks), profiles: reported };
    ctx.output.result(report, renderProfiles);
    return finish(checks);
  },
});

function passed(checks: readonly DoctorCheck[]): boolean {
  return !checks.some((check) => check.status === "fail");
}

function finish(checks: readonly DoctorCheck[]): number {
  const failed = checks.filter((check) => check.status === "fail");
  if (failed.length === 0) return SUCCESS_EXIT_CODE;
  log.warn(color.yellow(`Doctor found ${failed.length} problem(s): ${failed.map((check) => check.detail).join("; ")}`));
  return PROBLEMS_EXIT_CODE;
}

async function credentialLines(settings: CredentialsConfig | undefined, checks: DoctorCheck[]): Promise<string[]> {
  const lines = [`${color.bold("GitHub credentials")} ${describeCredentials(settings)}`, ...apiRootLines(checks)];
  if (settings?.mode !== "app") return lines;
  const problem = await privateKeyProblem(settings.privateKeyPath);
  if (!problem) return lines;
  checks.push({ detail: `the private key ${problem}`, id: "credentials", status: "fail" });
  return [...lines, color.yellow(`  The private key ${problem}`)];
}

function apiRootLines(checks: DoctorCheck[]): string[] {
  if (!process.env[API_URL_ENV]) return [];
  try {
    const source = color.dim(`(from ${API_URL_ENV}; Hydra sends its tokens there)`);
    return [`${color.bold("GitHub API")} ${resolveApiUrl(process.env)} ${source}`];
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    checks.push({ detail: error.message, id: "api", status: "fail" });
    return [color.yellow(`  ${error.message}`), ...(error.hint ? [color.dim(`  ${error.hint}`)] : [])];
  }
}

async function runnerReports(
  config: ConfigManager<HydraConfig>,
  profile: Profile,
  hooks: JobHooksConfig,
  entries: RunnerEntry[],
): Promise<DoctorRunner[]> {
  if (entries.length === 0) return [];

  const statuses = new Map((await createProvider(profile, config).list()).map((runner) => [runner.id, runner]));
  const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const runners: DoctorRunner[] = [];

  for (const entry of sorted) {
    const status = statuses.get(entry.id);
    if (!existsSync(join(entry.directory, RUNNER_FILE))) {
      runners.push({ id: entry.id, restart: false, status: status?.status ?? "unknown" });
      continue;
    }
    const { envModifiedAt, states } = await inspectJobHooks(entry.directory, hooks);
    runners.push({
      hooks: states,
      id: entry.id,
      restart: loadedBefore(status, envModifiedAt),
      status: status?.status ?? "unknown",
    });
  }

  return runners;
}

function loadedBefore(status: RunnerInfo | undefined, envModifiedAt: Date | null): boolean {
  if (status?.status !== "running" || !status.startedAt || !envModifiedAt) return false;
  return envModifiedAt > status.startedAt;
}

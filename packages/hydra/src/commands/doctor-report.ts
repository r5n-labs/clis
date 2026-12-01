import { color } from "@r5n/cli-core";
import { HOME_ENV, HOME_FLAG, type OtherHome } from "../home";
import type { HostLookup, JobHookState } from "../providers";
import type { JobHooksConfig } from "../types";

export type CheckStatus = "fail" | "warn";

export type DoctorCheck = { detail: string; id: string; status: CheckStatus };

export type DoctorRunner = {
  hooks?: { completed: JobHookState; started: JobHookState };
  id: string;
  restart: boolean;
  status: string;
};

export type DoctorProfile = {
  dns: { enabled: boolean; lookups?: HostLookup[]; timeoutSeconds: number };
  name: string;
  runners: DoctorRunner[];
  url: string;
  workspaceCleanup: JobHooksConfig["workspaceCleanup"];
};

export type DoctorReport = {
  checks: DoctorCheck[];
  dnsServers?: string[];
  home: string;
  ok: boolean;
  profiles: DoctorProfile[];
};

export const NEEDS_UPDATE: ReadonlySet<JobHookState> = new Set(["missing", "outdated"]);

const HOOK_STATE_LABELS: Record<JobHookState, { paint: (text: string) => string; text: string }> = {
  configured: { paint: color.green, text: "configured" },
  foreign: { paint: color.yellow, text: "set to another script" },
  missing: { paint: color.yellow, text: "missing" },
  off: { paint: color.dim, text: "off" },
  outdated: { paint: color.yellow, text: "outdated" },
};

export function homeLines(home: string, others: readonly OtherHome[]): string[] {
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

export function profileChecks(profile: DoctorProfile): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  for (const lookup of profile.dns.lookups ?? []) {
    if (lookup.addresses.length > 0) continue;
    checks.push({
      detail: `${lookup.host} did not resolve${lookup.timedOut ? " before the lookup timed out" : ""}`,
      id: `dns:${profile.name}:${lookup.host}`,
      status: profile.dns.enabled ? "fail" : "warn",
    });
  }
  for (const runner of profile.runners) {
    const id = `runner:${profile.name}:${runner.id}`;
    if (!runner.hooks) {
      checks.push({
        detail: `${runner.id} is recorded, but no runner is registered in its directory`,
        id,
        status: "warn",
      });
      continue;
    }
    const states = [runner.hooks.started, runner.hooks.completed];
    if (states.some((state) => NEEDS_UPDATE.has(state))) {
      checks.push({ detail: `${runner.id} has missing or outdated job hooks`, id, status: "fail" });
    } else if (states.includes("foreign")) {
      checks.push({ detail: `${runner.id} runs another job hook script`, id, status: "warn" });
    }
    if (runner.restart)
      checks.push({ detail: `${runner.id} needs a restart to load its job hooks`, id, status: "warn" });
  }
  return checks;
}

export function renderProfiles(report: DoctorReport): string {
  const servers = report.dnsServers ?? [];
  const lines = [`${color.bold("DNS servers")} ${servers.length > 0 ? servers.join(", ") : color.dim("unknown")}`];
  for (const profile of report.profiles) {
    lines.push("", `${color.bold(profile.name)} ${color.dim(profile.url)}`, ...profileLines(profile));
  }

  const runners = report.profiles.flatMap((profile) => profile.runners);
  const hooks = runners.flatMap((runner) => (runner.hooks ? [runner.hooks.started, runner.hooks.completed] : []));
  if (hooks.some((state) => NEEDS_UPDATE.has(state))) {
    lines.push("", color.yellow(`Run ${color.green("hydra legacy update")} to write the missing hooks.`));
  }
  if (runners.some((runner) => !runner.hooks)) {
    lines.push(
      "",
      color.yellow(`Drop records marked "no runner here" with ${color.green("hydra legacy remove <profile> <id>")}.`),
    );
  }
  if (runners.some((runner) => runner.restart)) {
    lines.push(
      "",
      color.yellow(
        `Restart runners marked "restart" once they are idle: hydra legacy halt <profile> && hydra legacy start <profile>`,
      ),
    );
  }
  return lines.join("\n");
}

function profileLines(profile: DoctorProfile): string[] {
  const { dns, workspaceCleanup } = profile;
  const lines = [`  DNS wait: ${dns.enabled ? `on, up to ${dns.timeoutSeconds} s` : color.dim("off")}`];
  if (!dns.lookups) lines.push(color.yellow("    No dscacheutil or getent to look hosts up with"));
  for (const lookup of dns.lookups ?? []) lines.push(lookupLine(lookup));

  const detail = workspaceCleanup.keepToolCache ? "keeps _tool" : "empties _tool";
  lines.push(`  Workspace cleanup: ${workspaceCleanup.enabled ? `on, ${detail}` : color.dim("off")}`);
  if (profile.runners.length === 0) return [...lines, color.dim("  No runners.")];
  return [...lines, ...profile.runners.map(runnerLine)];
}

function lookupLine({ addresses, durationMs, host, timedOut }: HostLookup): string {
  if (addresses.length > 0) {
    return `    ${color.green("✓")} ${host} ${color.dim(`${durationMs} ms · ${addresses.join(", ")}`)}`;
  }
  const reason = timedOut ? `timed out after ${durationMs} ms` : `no address after ${durationMs} ms`;
  return `    ${color.red("✗")} ${host} ${color.red(reason)}`;
}

function runnerLine(runner: DoctorRunner): string {
  if (!runner.hooks) return `  ${runner.id}  ${color.yellow("no runner here")}`;
  return [
    `  ${runner.id}`,
    color.dim(runner.status),
    `DNS wait ${stateLabel(runner.hooks.started)}`,
    `cleanup ${stateLabel(runner.hooks.completed)}`,
    runner.restart ? color.yellow("restart") : "",
  ]
    .filter(Boolean)
    .join("  ");
}

function stateLabel(state: JobHookState): string {
  const { paint, text } = HOOK_STATE_LABELS[state];
  return paint(text);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

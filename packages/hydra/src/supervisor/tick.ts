import { type ConfigManager, Exit, errorMessage } from "@r5n/cli-core";
import type { Alert } from "../alerts";
import { loadConfig } from "../config/load";
import { homeOf } from "../home";
import { createProvider } from "../providers";
import type { RunnerProvider } from "../providers/types";
import { assertRecordedDirectory } from "../runner-records";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { DEFAULT_RESTART, FRESH_TRACK, observe, type RestartSettings, type Track } from "./policy";

export type ProviderFactory = (profile: Profile, config: ConfigManager<HydraConfig>) => RunnerProvider;

export type TickDeps = {
  config: ConfigManager<HydraConfig>;
  emit(line: string): void;
  now(): number;
  providerFor?: ProviderFactory;
  raise(alert: Alert): void;
  settings?: RestartSettings;
  tracks: Map<string, Track>;
};

export type TickReport = { alive: Set<string>; crashLoops: string[]; failed: string[]; restarted: string[] };

const MS_PER_MINUTE = 60_000;

export function runnerKey(profile: string, id: string): string {
  return `${profile}/${id}`;
}

export function recordedRunning(config: ConfigManager<HydraConfig>, profile: string): (id: string) => boolean {
  const home = homeOf(config);
  return (id) => {
    const fresh = loadConfig(home);
    if (fresh.failure) return false;
    return (fresh.get("runners") ?? []).some(
      (entry) => entry.profile === profile && entry.id === id && entry.desired === "running",
    );
  };
}

export async function superviseRunners(deps: TickDeps): Promise<TickReport> {
  const providerFor = deps.providerFor ?? createProvider;
  const settings = deps.settings ?? DEFAULT_RESTART;
  const report: TickReport = { alive: new Set(), crashLoops: [], failed: [], restarted: [] };
  const wanted = (deps.config.get("runners") ?? []).filter((entry) => entry.desired === "running");
  const profiles = deps.config.get("profiles");

  for (const [profileName, entries] of Map.groupBy(wanted, (entry) => entry.profile)) {
    const profile = Object.hasOwn(profiles, profileName) ? profiles[profileName] : undefined;
    if (profile?.provider !== "github") continue;
    await superviseProfile(deps, {
      entries,
      profile,
      profileName,
      provider: providerFor(profile, deps.config),
      report,
      settings,
    });
  }

  const keys = new Set(wanted.map((entry) => runnerKey(entry.profile, entry.id)));
  for (const key of deps.tracks.keys()) if (!keys.has(key)) deps.tracks.delete(key);
  return report;
}

type ProfileRun = {
  entries: RunnerEntry[];
  profile: Profile;
  profileName: string;
  provider: RunnerProvider;
  report: TickReport;
  settings: RestartSettings;
};

async function superviseProfile(deps: TickDeps, run: ProfileRun): Promise<void> {
  const { entries, profileName, provider, report, settings } = run;
  const running = new Set(
    (await provider.list()).filter((runner) => runner.status === "running").map((runner) => runner.id),
  );

  for (const entry of entries) {
    const key = runnerKey(profileName, entry.id);
    const { track, verdict } = observe(
      deps.tracks.get(key) ?? FRESH_TRACK,
      running.has(entry.id),
      deps.now(),
      settings,
    );
    deps.tracks.set(key, track);

    switch (verdict) {
      case "healthy":
        report.alive.add(key);
        break;
      case "restart":
        await restart(deps, run, entry, track);
        break;
      case "crash-loop": {
        const minutes = Math.round(settings.windowMs / MS_PER_MINUTE);
        const until = new Date(track.crashLoopUntil ?? deps.now()).toISOString();
        deps.emit(
          `${key} kept exiting: ${settings.maxRestarts} restarts in ${minutes} minutes; leaving it until ${until}`,
        );
        deps.raise({
          detail: `${settings.maxRestarts} restarts in ${minutes} minutes; left alone until ${until}`,
          profile: profileName,
          reason: "runner-crash-loop",
          runner: entry.id,
        });
        report.crashLoops.push(key);
        break;
      }
      case "cooling":
      case "wait":
        break;
    }
  }
}

async function restart(deps: TickDeps, run: ProfileRun, entry: RunnerEntry, track: Track): Promise<void> {
  const { profile, profileName, provider, report } = run;
  const key = runnerKey(profileName, entry.id);
  try {
    assertRecordedDirectory(profile, entry);
    const [outcome] = await provider.start([entry.id], { wanted: recordedRunning(deps.config, profileName) });
    if (outcome === "unwanted") {
      deps.emit(`${key} was stopped meanwhile; left it stopped`);
      return;
    }
    if (outcome === "running") {
      report.alive.add(key);
      deps.emit(`${key} was running already; recorded its process`);
      return;
    }
    report.restarted.push(key);
    report.alive.add(key);
    deps.emit(`${key} was not running; started it (attempt ${track.failures})`);
    deps.raise({
      detail: `it was not running and was started again (attempt ${track.failures})`,
      profile: profileName,
      reason: "runner-down",
      runner: entry.id,
    });
  } catch (error) {
    const message = error instanceof Exit ? error.message : errorMessage(error);
    report.failed.push(key);
    deps.emit(`${key} was not running and could not be started: ${message}`);
    deps.raise({ detail: message, profile: profileName, reason: "runner-down", runner: entry.id });
  }
}

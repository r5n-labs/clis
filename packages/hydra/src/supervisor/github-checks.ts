import { type ConfigManager, Exit, errorMessage } from "@r5n/cli-core";
import type { Alert } from "../alerts";
import { type GitHubConnection, type GitHubRunner, listRunners } from "../github";
import { createProvider } from "../providers";
import {
  anyBlocked,
  compareFleet,
  deleteStaleRegistration,
  profileTarget,
  scopeKey,
  staleRegistrations,
} from "../reconcile";
import type { HydraConfig, RunnerEntry } from "../types";
import { type ProviderFactory, recordedRunning, runnerKey } from "./tick";

export const OFFLINE_AFTER_MS = 10 * 60_000;

export type OfflineDeps = {
  alive: ReadonlySet<string>;
  config: ConfigManager<HydraConfig>;
  connection: GitHubConnection;
  emit(line: string): void;
  now(): number;
  offlineAfterMs?: number;
  offlineSince: Map<string, number>;
  providerFor?: ProviderFactory;
  raise(alert: Alert): void;
};

export type OfflineReport = { offline: string[]; restarted: string[] };

export type ReconcileDeps = {
  config: ConfigManager<HydraConfig>;
  connection: GitHubConnection;
  emit(line: string): void;
};

const ONLINE = "online";

export async function checkOffline(deps: OfflineDeps): Promise<OfflineReport> {
  const report: OfflineReport = { offline: [], restarted: [] };
  const profiles = deps.config.get("profiles");
  const wanted = (deps.config.get("runners") ?? []).filter(
    (entry) => entry.desired === "running" && deps.alive.has(runnerKey(entry.profile, entry.id)),
  );
  const seen = new Set<string>();

  for (const [profileName, entries] of Map.groupBy(wanted, (entry) => entry.profile)) {
    const profile = Object.hasOwn(profiles, profileName) ? profiles[profileName] : undefined;
    if (profile?.provider !== "github") continue;
    const listed = await listScope(deps, profileTarget(profileName, profile.url));
    if (!listed) continue;
    const byName = new Map(listed.map((runner) => [runner.name, runner]));

    for (const entry of entries) {
      const key = runnerKey(profileName, entry.id);
      seen.add(key);
      const github = byName.get(entry.name);
      if (github?.status === ONLINE) {
        deps.offlineSince.delete(key);
        continue;
      }
      const since = deps.offlineSince.get(key) ?? deps.now();
      deps.offlineSince.set(key, since);
      if (deps.now() - since < (deps.offlineAfterMs ?? OFFLINE_AFTER_MS)) continue;
      report.offline.push(key);
      if (await recover(deps, entry, key, github, since)) report.restarted.push(key);
    }
  }

  for (const key of deps.offlineSince.keys()) if (!seen.has(key)) deps.offlineSince.delete(key);
  return report;
}

export async function reconcileStale(deps: ReconcileDeps): Promise<number> {
  const { scopes, unreadableHomes } = await compareFleet(deps.config, deps.connection);
  if (anyBlocked(scopes) || unreadableHomes.length > 0) {
    deps.emit("not deleting stale registrations: another Hydra home may record these runners");
    return 0;
  }
  let deleted = 0;
  for (const registration of staleRegistrations(scopes)) {
    const outcome = await deleteStaleRegistration(deps.connection, registration);
    deps.emit(`${registration.row.github.name} · id ${registration.row.github.id} · ${outcome}`);
    if (outcome === "deleted") deleted++;
  }
  return deleted;
}

async function listScope(
  deps: OfflineDeps,
  target: ReturnType<typeof profileTarget>,
): Promise<GitHubRunner[] | undefined> {
  try {
    return await listRunners(deps.connection.client, target);
  } catch (error) {
    deps.emit(`cannot read the runners of ${scopeKey(target)}: ${errorMessage(error)}`);
    return undefined;
  }
}

async function recover(
  deps: OfflineDeps,
  entry: RunnerEntry,
  key: string,
  github: GitHubRunner | undefined,
  since: number,
): Promise<boolean> {
  const state = github ? `shows it ${github.status}` : "does not list it";
  const detail = `its process runs, but GitHub ${state} since ${new Date(since).toISOString()}`;
  deps.raise({ detail, profile: entry.profile, reason: "runner-offline", runner: entry.id });

  const profile = deps.config.get("profiles")[entry.profile];
  if (!profile) return false;
  const provider = (deps.providerFor ?? createProvider)(profile, deps.config);
  try {
    if (await provider.busy(entry.id)) {
      deps.emit(`${key}: ${detail}; it is running a job, so it is left alone`);
      return false;
    }
    await provider.stop([entry.id]);
    const [outcome] = await provider.start([entry.id], { wanted: recordedRunning(deps.config, entry.profile) });
    deps.offlineSince.delete(key);
    if (outcome === "unwanted") {
      deps.emit(`${key}: ${detail}; it was stopped meanwhile, so it is left stopped`);
      return false;
    }
    deps.emit(`${key}: ${detail}; restarted it`);
    return true;
  } catch (error) {
    deps.emit(
      `${key}: ${detail}; could not restart it: ${error instanceof Exit ? error.message : errorMessage(error)}`,
    );
    return false;
  }
}

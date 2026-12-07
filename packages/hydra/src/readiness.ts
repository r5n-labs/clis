import { type ConfigManager, UsageError } from "@r5n/cli-core";
import { type GitHubConnection, githubConnection, listRunners } from "./github";
import { profileTarget } from "./reconcile/fleet";
import { positiveInteger } from "./schema";
import type { HydraConfig, Profile } from "./types";

export type Readiness = { online: string[]; pending: string[] };

export type ReadinessRequest = {
  config: ConfigManager<HydraConfig>;
  connection?: GitHubConnection;
  ids: readonly string[];
  pollMs?: number;
  profile: Profile;
  profileName: string;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs: number;
};

export const WAIT_DEFAULT_SECONDS = 120;

const DEFAULT_POLL_MS = 3_000;
const TIMEOUT_ERROR = "--timeout must be a positive whole number of seconds";
const ONLINE = "online";

export function parseWaitSeconds(value: unknown): number {
  try {
    return positiveInteger(value);
  } catch {
    throw new UsageError(TIMEOUT_ERROR);
  }
}

export async function awaitOnline(request: ReadinessRequest): Promise<Readiness> {
  const { config, ids, profile, profileName, timeoutMs } = request;
  const connection = request.connection ?? githubConnection(config);
  const sleep = request.sleep ?? Bun.sleep;
  const pollMs = request.pollMs ?? DEFAULT_POLL_MS;
  const target = profileTarget(profileName, profile.url);
  const names = new Map(
    (config.get("runners") ?? [])
      .filter((entry) => entry.profile === profileName && ids.includes(entry.id))
      .map((entry) => [entry.name, entry.id]),
  );
  const deadline = Date.now() + timeoutMs;
  const online = new Set<string>();

  while (true) {
    const listed = await listRunners(connection.client, target);
    for (const runner of listed) {
      const id = names.get(runner.name);
      if (id !== undefined && runner.status === ONLINE) online.add(id);
    }
    if (online.size === names.size || Date.now() >= deadline) break;
    await sleep(pollMs);
  }

  return { online: ids.filter((id) => online.has(id)), pending: ids.filter((id) => !online.has(id)) };
}

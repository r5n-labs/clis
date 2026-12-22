import type { UserEnvironment } from "../integrations/user-paths";
import { readCache } from "./cache";
import { checkOff } from "./enabled";
import { registryLocation } from "./location";
import { isNewer, newestRelease } from "./version";

export type CachedRelease = { current: string; latest: string; newer: boolean; checkedAt: string };
export type UpdateNotice = { current: string; latest: string; command: string };

export const APPLY_COMMAND = "ari update --apply";

export function cachedRelease(current: string, env: UserEnvironment = process.env): CachedRelease | null {
  if (checkOff(env) !== null) return null;
  const location = registryLocation(env);
  const cache = readCache(env);
  if (location.kind === "failed" || cache === null || cache.registry !== location.url || cache.checkedAt === null) {
    return null;
  }
  const latest = newestRelease(current, cache);
  if (latest === null) return null;
  return { checkedAt: cache.checkedAt, current, latest, newer: isNewer(latest, current) };
}

export function updateNotice(current: string, env: UserEnvironment = process.env): UpdateNotice | null {
  const release = cachedRelease(current, env);
  return release === null || !release.newer ? null : { command: APPLY_COMMAND, current, latest: release.latest };
}

export function availableText({ current, latest }: UpdateNotice): string {
  return `Ariadne ${latest} is available (this is ${current})`;
}

export function sessionLine(notice: UpdateNotice): string {
  return `Setup: ${availableText(notice)}; ask the person to run '${notice.command}'`;
}

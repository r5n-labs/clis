import { errorMessage } from "@r5n/cli-core";
import type { UserEnvironment } from "../integrations/user-paths";
import { answeredCache, cachePath, failedCache, readCache, type UpdateCache, writeCache } from "./cache";
import { networkOff } from "./enabled";
import { registryLocation } from "./location";
import { fetchDistTags } from "./registry";
import { newestRelease, type ReleaseTags } from "./version";

export type CheckResult = {
  tags: ReleaseTags;
  latest: string | null;
  checkedAt: string | null;
  reason: string | null;
  warning: string | null;
};

const NO_TAGS: ReleaseTags = { latest: null, next: null };

export async function checkNow(current: string, env: UserEnvironment): Promise<CheckResult> {
  const off = networkOff(env);
  if (off !== null) return unknown(off, null);
  const location = registryLocation(env);
  if (location.kind === "failed") return unknown(location.reason, null);
  const answer = await fetchDistTags(location.url);
  const previous = readCache(env);
  if (answer.kind === "failed") {
    return unknown(answer.reason, stored(env, failedCache(previous, location.url, Date.now(), answer.reason)));
  }
  const { latest, next } = answer.tags;
  const cache = answeredCache(location.url, Date.now(), latest, next);
  return {
    checkedAt: cache.checkedAt,
    latest: newestRelease(current, answer.tags),
    reason: null,
    tags: answer.tags,
    warning: stored(env, cache),
  };
}

function unknown(reason: string, warning: string | null): CheckResult {
  return { checkedAt: null, latest: null, reason, tags: NO_TAGS, warning };
}

function stored(env: UserEnvironment, cache: UpdateCache): string | null {
  try {
    writeCache(env, cache);
    return null;
  } catch (error) {
    return `ari could not write ${cachePath(env)} (${errorMessage(error)})`;
  }
}

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { enums, nullable, object, string } from "banditypes";
import { writeAtomically } from "../hooks/settings-file";
import { type UserEnvironment, userState } from "../integrations/user-paths";
import { isSemver } from "./version";

export type UpdateCache = {
  schema: 1;
  attemptedAt: string;
  checkedAt: string | null;
  registry: string;
  latest: string | null;
  next: string | null;
  failure: string | null;
};

export const CACHE_FILE = "update.json";
export const LOCK_FILE = "update.lock";
export const UNFINISHED_REFRESH = "the refresh did not finish";

const CACHE_SCHEMA = 1 as const;
const PRIVATE_MODE = 0o600;
const MAX_CACHE_BYTES = 64 * 1024;
const HOUR_MS = 3_600_000;
const SUCCESS_TTL_MS = 24 * HOUR_MS;
const FAILURE_TTL_MS = 6 * HOUR_MS;
const nullableString = string().or(nullable());
const cacheSchema = object({
  attemptedAt: string(),
  checkedAt: nullableString,
  failure: nullableString,
  latest: nullableString,
  next: nullableString,
  registry: string(),
  schema: enums([CACHE_SCHEMA]),
});

export function cachePath(env: UserEnvironment): string {
  return join(userState(env), CACHE_FILE);
}

export function lockPath(env: UserEnvironment): string {
  return join(userState(env), LOCK_FILE);
}

export function readCache(env: UserEnvironment): UpdateCache | null {
  const path = cachePath(env);
  try {
    if (!existsSync(path) || statSync(path).size > MAX_CACHE_BYTES) return null;
    const cache = cacheSchema(JSON.parse(readFileSync(path, "utf8")));
    if (Number.isNaN(Date.parse(cache.attemptedAt))) return null;
    if (cache.latest !== null && !isSemver(cache.latest)) return null;
    return { ...cache, next: cache.next !== null && isSemver(cache.next) ? cache.next : null };
  } catch {
    return null;
  }
}

export function writeCache(env: UserEnvironment, cache: UpdateCache): void {
  writeAtomically(cachePath(env), `${JSON.stringify(cache, null, 2)}\n`, PRIVATE_MODE);
}

export function isStale(cache: UpdateCache | null, registry: string, now: number): boolean {
  if (cache === null || cache.registry !== registry) return true;
  const attempted = Date.parse(cache.attemptedAt);
  if (attempted > now) return true;
  return now - attempted >= (cache.failure === null ? SUCCESS_TTL_MS : FAILURE_TTL_MS);
}

export function attemptStamp(previous: UpdateCache | null, registry: string, now: number): UpdateCache {
  const kept = previous !== null && previous.registry === registry ? previous : null;
  return {
    attemptedAt: new Date(now).toISOString(),
    checkedAt: kept?.checkedAt ?? null,
    failure: UNFINISHED_REFRESH,
    latest: kept?.latest ?? null,
    next: kept?.next ?? null,
    registry,
    schema: CACHE_SCHEMA,
  };
}

export function answeredCache(registry: string, now: number, latest: string, next: string | null): UpdateCache {
  const at = new Date(now).toISOString();
  return { attemptedAt: at, checkedAt: at, failure: null, latest, next, registry, schema: CACHE_SCHEMA };
}

export function failedCache(previous: UpdateCache | null, registry: string, now: number, reason: string): UpdateCache {
  return { ...attemptStamp(previous, registry, now), failure: reason };
}

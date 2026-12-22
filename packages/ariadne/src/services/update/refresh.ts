import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { acquireLockFile, type LockHolder, releaseLockFile } from "@r5n/cli-core";
import { minimalEnvironment } from "../agent-process";
import { type UserEnvironment, userState } from "../integrations/user-paths";
import { selfArgv } from "../run-worker-process";
import { attemptStamp, isStale, lockPath, readCache, writeCache } from "./cache";
import { checkOff } from "./enabled";
import { NPM_REGISTRY_VARIABLE, REGISTRY_VARIABLE, registryLocation } from "./location";

export type RefreshOutcome = "off" | "fresh" | "busy" | "started";

export const LOCK_OWNER_VARIABLE = "ARI_UPDATE_LOCK";

const LOCK_STALE_MS = 60_000;
const LOCK_POLL_MS = 10;
const CHILD_ARGS = ["update", "--json"];
const NETWORK_VARIABLES = [
  REGISTRY_VARIABLE,
  NPM_REGISTRY_VARIABLE,
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
];

export function refreshWhenStale(): RefreshOutcome {
  const env = process.env;
  if (checkOff(env) !== null) return "off";
  const location = registryLocation(env);
  if (location.kind === "failed") return "off";
  if (!isStale(readCache(env), location.url, Date.now())) return "fresh";
  mkdirSync(userState(env), { recursive: true });
  const owner = randomUUID();
  const lock = lockPath(env);
  if (!acquireLockFile(lock, { isStale: untouchedTooLong, owner, pollMs: LOCK_POLL_MS, timeoutMs: 0 })) return "busy";
  try {
    const cache = readCache(env);
    if (!isStale(cache, location.url, Date.now())) {
      releaseLockFile(lock, owner);
      return "fresh";
    }
    writeCache(env, attemptStamp(cache, location.url, Date.now()));
    startRefresh(owner);
    return "started";
  } catch (error) {
    releaseLockFile(lock, owner);
    throw error;
  }
}

export function releaseRefreshLock(env: UserEnvironment = process.env): void {
  const owner = env[LOCK_OWNER_VARIABLE];
  if (owner === undefined || owner.length === 0) return;
  releaseLockFile(lockPath(env), owner);
}

function startRefresh(owner: string): void {
  const child = Bun.spawn(selfArgv(CHILD_ARGS), {
    detached: true,
    env: { ...minimalEnvironment(NETWORK_VARIABLES), [LOCK_OWNER_VARIABLE]: owner },
    stderr: "ignore",
    stdin: "ignore",
    stdout: "ignore",
  });
  child.unref();
}

function untouchedTooLong(holder: LockHolder): boolean {
  return Date.now() - holder.modifiedMs > LOCK_STALE_MS;
}

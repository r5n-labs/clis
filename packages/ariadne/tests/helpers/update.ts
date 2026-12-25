import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import { version } from "../../package.json";
import { type AriResult, ari, CLI_ENTRY } from "./cli";
import type { TestRepo } from "./git-repo";

export type CacheFixture = {
  attemptedAt: string;
  checkedAt?: string | null;
  latest?: string | null;
  next?: string | null;
  failure?: string | null;
  registry: string;
};

export const RUNNING_VERSION = version;
export const NEWER_VERSION = "99.0.0";
export const HOUR_MS = 3_600_000;

const EXECUTABLE_MODE = 0o755;

export function updateEnv(registry: string): Record<string, string> {
  return {
    ARI_UPDATE_CHECK: "1",
    ARI_UPDATE_REGISTRY: registry,
    CI: "",
    NO_UPDATE_NOTIFIER: "",
    npm_config_registry: "",
  };
}

export function homeOf(repo: TestRepo): string {
  return join(repo.parent, "home");
}

export function cacheFile(repo: TestRepo): string {
  return join(homeOf(repo), ".ari", "update.json");
}

export function lockFile(repo: TestRepo): string {
  return join(homeOf(repo), ".ari", "update.lock");
}

export function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * HOUR_MS).toISOString();
}

export function writeCache(repo: TestRepo, fixture: CacheFixture): void {
  const path = cacheFile(repo);
  mkdirSync(dirname(path), { recursive: true });
  const cache = {
    attemptedAt: fixture.attemptedAt,
    checkedAt: fixture.checkedAt === undefined ? fixture.attemptedAt : fixture.checkedAt,
    failure: fixture.failure ?? null,
    latest: fixture.latest ?? null,
    next: fixture.next ?? null,
    registry: fixture.registry,
    schema: 1,
  };
  writeFileSync(path, `${JSON.stringify(cache)}\n`);
}

export function readCache(repo: TestRepo): Record<string, unknown> | null {
  const path = cacheFile(repo);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>) : null;
}

export async function sessionStart(repo: TestRepo, env: Record<string, string>, cwd?: string): Promise<AriResult> {
  return ari(repo, ["hook", "claude", "session-start"], {
    cwd,
    env,
    stdin: JSON.stringify({ cwd: cwd ?? repo.root, source: "startup" }),
  });
}

export async function refreshSettled(repo: TestRepo): Promise<void> {
  await until(
    () => !existsSync(lockFile(repo)) && readCache(repo)?.failure !== "the refresh did not finish",
    "the detached update refresh to finish",
    { timeoutMs: 20_000 },
  );
}

export function fixtureEntry(repo: TestRepo, segments: string, terminal: boolean): string {
  const entry = join(repo.parent, "store", segments, "dist", "cli.js");
  mkdirSync(dirname(entry), { recursive: true });
  const tty = terminal
    ? [
        'Object.defineProperty(process.stdin, "isTTY", { value: true });',
        'Object.defineProperty(process.stdout, "isTTY", { value: true });',
      ]
    : [];
  writeFileSync(entry, [...tty, `await import(${JSON.stringify(CLI_ENTRY)});`, ""].join("\n"));
  return entry;
}

export function shimDirectory(repo: TestRepo, name: string): string {
  const directory = join(repo.parent, name);
  mkdirSync(directory, { recursive: true });
  return directory;
}

export function writeShim(directory: string, name: string, script: string): string {
  const path = join(directory, name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, EXECUTABLE_MODE);
  return path;
}

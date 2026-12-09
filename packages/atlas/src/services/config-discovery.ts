import { existsSync, lstatSync, type Stats, statSync } from "node:fs";
import { delimiter, dirname, join, parse, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { ATLAS_CONFIG_FILE, ATLAS_DIR, TRUST_ALL_DIRECTORIES, TRUSTED_DIRS_ENV } from "../constants";
import { canonicalPath, homeDirectory, resolvePath } from "../utils";

export type DiscoveryOptions = { cwd?: string; env?: Record<string, string | undefined>; home?: string; uid?: number };

type DiscoveredConfig = { cwd: string; globalPath?: string; home: string; projectPath?: string; projectRoot?: string };

type TrustPolicy = { owners: ReadonlySet<number>; trustedDirectories: readonly string[] };

const ROOT_UID = 0;
const WORLD_WRITABLE_BIT = 0o002;
const UNTRUSTED_CONFIG_TAG = "AtlasUntrustedConfig";
const UID_PATTERN = /^\d+$/;

export function discoverAtlasConfig(options: DiscoveryOptions = {}): DiscoveredConfig {
  const cwd = resolve(options.cwd ?? process.cwd());
  const home = resolve(options.home ?? homeDirectory());
  const globalCandidate = join(home, ATLAS_DIR, ATLAS_CONFIG_FILE);
  const globalPath = existsSync(globalCandidate) ? globalCandidate : undefined;
  const projectPath = findProjectConfig(cwd, home, trustPolicy(options));
  const projectRoot = projectPath ? dirname(dirname(projectPath)) : undefined;

  return { cwd, globalPath, home, projectPath, projectRoot };
}

export function nearestProjectConfig(cwd: string, home: string): string | undefined {
  return findProjectConfig(resolve(cwd), resolve(home), undefined);
}

function findProjectConfig(cwd: string, home: string, policy: TrustPolicy | undefined): string | undefined {
  const root = parse(cwd).root;
  let homeIdentity: string | undefined;
  let current = cwd;

  while (true) {
    const candidate = join(current, ATLAS_DIR, ATLAS_CONFIG_FILE);
    if (existsSync(candidate)) {
      homeIdentity ??= canonicalPath(home);
      const isHome = current === home || canonicalPath(current) === homeIdentity;
      if (!isHome) {
        assertTrustedConfig(current, candidate, policy);
        return candidate;
      }
    }
    if (current === root) return undefined;
    current = dirname(current);
  }
}

function trustPolicy(options: DiscoveryOptions): TrustPolicy | undefined {
  const uid = options.uid ?? process.getuid?.();
  if (uid === undefined) return undefined;

  const env = options.env ?? process.env;
  const sudoUid = uid === ROOT_UID ? parseUid(env.SUDO_UID) : undefined;
  const owners = new Set([uid, ROOT_UID, ...(sudoUid === undefined ? [] : [sudoUid])]);
  return { owners, trustedDirectories: parseTrustedDirectories(env[TRUSTED_DIRS_ENV]) };
}

function parseUid(value: string | undefined): number | undefined {
  return value !== undefined && UID_PATTERN.test(value) ? Number(value) : undefined;
}

function parseTrustedDirectories(value: string | undefined): string[] {
  return (value ?? "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function assertTrustedConfig(rootDir: string, configPath: string, policy: TrustPolicy | undefined): void {
  if (!policy || isTrustedDirectory(rootDir, policy.trustedDirectories)) return;

  const atlasDir = join(rootDir, ATLAS_DIR);
  const atlasDirLink = inspect(atlasDir, configPath, lstatSync);
  const atlasDirTarget = inspect(atlasDir, configPath, statSync);
  const configTarget = inspect(configPath, configPath, statSync);
  const targets: ReadonlyArray<readonly [string, Stats]> = [
    [atlasDir, atlasDirTarget],
    [configPath, configTarget],
  ];

  for (const [path, stats] of [[atlasDir, atlasDirLink] as const, ...targets]) {
    if (!policy.owners.has(stats.uid)) {
      throw untrustedConfig(configPath, rootDir, `${path} is owned by uid ${stats.uid}`);
    }
  }

  for (const [path, stats] of targets) {
    if ((stats.mode & WORLD_WRITABLE_BIT) !== 0) {
      throw untrustedConfig(configPath, rootDir, `${path} is writable by every user`);
    }
  }
}

function isTrustedDirectory(rootDir: string, trustedDirectories: readonly string[]): boolean {
  if (trustedDirectories.includes(TRUST_ALL_DIRECTORIES)) return true;
  if (trustedDirectories.length === 0) return false;

  const identity = canonicalPath(rootDir);
  return trustedDirectories.some((entry) => canonicalPath(resolvePath(entry)) === identity);
}

function inspect(path: string, configPath: string, read: (path: string) => Stats): Stats {
  try {
    return read(path);
  } catch (error) {
    throw new Exit(`Failed to inspect Atlas config ${configPath}`, `Check that ${path} is readable`, undefined, {
      cause: error,
      tag: UNTRUSTED_CONFIG_TAG,
    });
  }
}

function untrustedConfig(configPath: string, rootDir: string, reason: string): Exit {
  return new Exit(
    `Refusing to use Atlas config ${configPath}: ${reason}`,
    `Remove it if you did not create it, or trust it with ${TRUSTED_DIRS_ENV}=${rootDir}`,
    undefined,
    { tag: UNTRUSTED_CONFIG_TAG },
  );
}

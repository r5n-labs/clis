import { macosGuestCap } from "../drivers/select";
import { AUTO_DRIVER, type GuestOs } from "../drivers/types";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import type { Profile } from "../types";
import { MAX_POOL_NAME_LENGTH, parsePool } from "./pool-schema";
import type { DemandSource, PoolConfig, PoolResources } from "./pools";

export type MigratedPool = { name: string; notes: string[]; pool: PoolConfig; profile: string };

export type SkippedProfile = { profile: string; reason: string };

export type Migration = { pools: MigratedPool[]; skipped: SkippedProfile[] };

export type MigrationOptions = { arch: string; taken: readonly string[] };

const DEFAULT_RUNNER_GROUP = "Default";
const SELF_HOSTED = "self-hosted";
const GITHUB_ORIGIN = "https://github.com";
const LABEL_SEPARATOR = ",";
const FALLBACK_NAME = "pool";
const FIRST_SUFFIX = 2;
const DEFAULT_RUNNERS = 1;
const NOT_NAME_CHARACTERS = /[^a-z0-9]+/g;
const EDGE_HYPHENS = /^-+|-+$/g;
const GUEST_OS: Record<"linux" | "osx", GuestOs> = { linux: "linux", osx: "macos" };
const OS_LABELS: Record<GuestOs, string> = { linux: "Linux", macos: "macOS" };
const ARCH_LABELS: Record<string, string> = { arm: "ARM", arm64: "ARM64", ia32: "X86", x64: "X64" };
const DEMAND: Record<GuestOs, DemandSource> = { linux: "scaleset", macos: "poll" };
const RESOURCES: Record<GuestOs, PoolResources> = {
  linux: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
  macos: { cpus: 4, diskGiB: 60, memoryMiB: 8192 },
};

export function migrateProfiles(profiles: Record<string, Profile>, options: MigrationOptions): Migration {
  const taken = new Set(options.taken);
  const migration: Migration = { pools: [], skipped: [] };
  for (const [profile, settings] of Object.entries(profiles)) {
    const result = migrateProfile(profile, settings, options.arch, taken);
    if ("reason" in result) {
      migration.skipped.push(result);
      continue;
    }
    taken.add(result.name);
    migration.pools.push(result);
  }
  return migration;
}

function migrateProfile(
  profile: string,
  settings: Profile,
  arch: string,
  taken: ReadonlySet<string>,
): MigratedPool | SkippedProfile {
  if (settings.provider !== "github") {
    return { profile, reason: `pools serve GitHub only, and this profile uses ${settings.provider}` };
  }
  if (settings.os === "windows") return { profile, reason: "no slot driver runs Windows guests" };
  const github = target(settings.url);
  if (!github) return { profile, reason: `${settings.url} is not a GitHub organisation or repository URL` };

  const guestOs = GUEST_OS[settings.os];
  const url = canonicalUrl(github);
  const name = poolName(profile, taken);
  const archLabel = Object.hasOwn(ARCH_LABELS, arch) ? ARCH_LABELS[arch] : undefined;
  const runners = settings.numberOfMachines ?? DEFAULT_RUNNERS;
  const cap = macosGuestCap(AUTO_DRIVER, guestOs);
  const ceiling = Math.min(runners, cap?.guests ?? runners);
  const group = settings.runnerGroup?.trim();

  const notes = [
    name === profile ? "" : `named ${name}: pool names are unique lowercase words joined by hyphens`,
    url === settings.url ? "" : `url written as ${url}`,
    archLabel ? "" : `no architecture label: GitHub's label for ${arch} is not known`,
    cap && ceiling < runners
      ? `ceiling ${ceiling}, not ${runners}: ${cap.driver} runs at most ${ceiling} macOS guests per host`
      : "",
    github.kind === "org" && !group ? `runner group ${DEFAULT_RUNNER_GROUP}, which 0.x runners joined without one` : "",
    github.kind === "repo" && group ? "runnerGroup dropped: repository runners belong to no group" : "",
  ].filter(Boolean);

  const pool: PoolConfig = {
    ceiling,
    demand: DEMAND[guestOs],
    driver: AUTO_DRIVER,
    guestOs,
    labels: labelsFor(settings.labels, guestOs, archLabel),
    resources: { ...RESOURCES[guestOs] },
    ...(github.kind === "org" ? { runnerGroup: group || DEFAULT_RUNNER_GROUP } : {}),
    secretBearing: true,
    url,
  };
  return { name, notes, pool: parsePool(name, pool), profile };
}

function labelsFor(custom: string | undefined, guestOs: GuestOs, archLabel: string | undefined): string[] {
  const extra = (custom ?? "").split(LABEL_SEPARATOR).map((label) => label.trim());
  const labels: string[] = [];
  for (const label of [SELF_HOSTED, OS_LABELS[guestOs], archLabel ?? "", ...extra]) {
    if (label && !labels.some((kept) => kept.toLowerCase() === label.toLowerCase())) labels.push(label);
  }
  return labels;
}

function poolName(profile: string, taken: ReadonlySet<string>): string {
  const base = slug(profile, MAX_POOL_NAME_LENGTH) || FALLBACK_NAME;
  if (!taken.has(base)) return base;
  for (let suffix = FIRST_SUFFIX; ; suffix++) {
    const tail = `-${suffix}`;
    const name = `${slug(base, MAX_POOL_NAME_LENGTH - tail.length)}${tail}`;
    if (!taken.has(name)) return name;
  }
}

function slug(text: string, length: number): string {
  return text
    .toLowerCase()
    .replace(NOT_NAME_CHARACTERS, "-")
    .replace(EDGE_HYPHENS, "")
    .slice(0, length)
    .replace(EDGE_HYPHENS, "");
}

function target(url: string): GitHubTarget | undefined {
  try {
    return parseGitHubUrl(url);
  } catch {
    return undefined;
  }
}

function canonicalUrl(github: GitHubTarget): string {
  return github.kind === "org" ? `${GITHUB_ORIGIN}/${github.org}` : `${GITHUB_ORIGIN}/${github.owner}/${github.repo}`;
}

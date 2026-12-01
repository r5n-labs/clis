import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { ArgDefinition, ConfigManager } from "@r5n/cli-core";
import { UsageError } from "@r5n/cli-core";
import type { HydraConfig } from "./types";

export const HOME_DIR_NAME = ".hydra";
export const HOME_ENV = "HYDRA_HOME";
export const HOME_FLAG = "--home";
export const HOME_ARG: ArgDefinition = {
  description: "Use this state directory (absolute path)",
  displayDefault: `${HOME_ENV} or ~/.hydra`,
  type: "string",
};

const CONFIG_FILE = "config.json";
const RUNNERS_SUBDIR = "runners";
const SHARED_SUBDIR = "shared";
const END_OF_OPTIONS = "--";
const HOME_HINT = `Pass ${HOME_FLAG} <absolute path> or set ${HOME_ENV}`;

export type HomeEnv = Record<string, string | undefined>;

export type HomeSource = "default" | "environment" | "flag";

export type HomeResolution = { argv: string[]; home: string; source: HomeSource };

export type StatePaths = { config: string; home: string; runners: string; shared: string };

export type OtherHome = { counts?: { profiles: number; runners: number }; path: string };

export function defaultHome(env: HomeEnv): string {
  return join(env.HOME || homedir(), HOME_DIR_NAME);
}

export function resolveHome(argv: readonly string[], env: HomeEnv): HomeResolution {
  const { flag, rest } = extractHomeFlag(argv);
  if (flag !== undefined) return { argv: rest, home: absoluteHome(flag, HOME_FLAG), source: "flag" };

  const fromEnv = env[HOME_ENV];
  if (fromEnv) return { argv: rest, home: absoluteHome(fromEnv, HOME_ENV), source: "environment" };

  return { argv: rest, home: defaultHome(env), source: "default" };
}

export function statePaths(home: string): StatePaths {
  return {
    config: join(home, CONFIG_FILE),
    home,
    runners: join(home, RUNNERS_SUBDIR),
    shared: join(home, SHARED_SUBDIR),
  };
}

export function homeOf(config: ConfigManager<HydraConfig>): string {
  return dirname(config.path);
}

export function resolveStatePath(home: string, path: string): string {
  if (isAbsolute(path)) return path;
  return resolve(basename(home) === HOME_DIR_NAME ? dirname(home) : home, path);
}

export function workingDirectoryHome(home: string, cwd: string): string | undefined {
  const candidate = join(cwd, HOME_DIR_NAME);
  return isHome(candidate) && !sameDirectory(candidate, home) ? candidate : undefined;
}

export function findOtherHomes(home: string, cwd: string, env: HomeEnv): OtherHome[] {
  const candidates = [...ancestors(cwd).map((directory) => join(directory, HOME_DIR_NAME)), defaultHome(env)];
  const found: string[] = [];

  for (const candidate of candidates) {
    if (!isHome(candidate) || sameDirectory(candidate, home)) continue;
    if (found.some((other) => sameDirectory(other, candidate))) continue;
    found.push(candidate);
  }

  return found.map((path) => ({ counts: countState(path), path }));
}

function extractHomeFlag(argv: readonly string[]): { flag: string | undefined; rest: string[] } {
  const rest: string[] = [];
  let flag: string | undefined;

  for (let index = 0; index < argv.length; index++) {
    const token = argv[index] as string;
    if (token === END_OF_OPTIONS) {
      rest.push(...argv.slice(index));
      break;
    }

    const inline = token.startsWith(`${HOME_FLAG}=`);
    if (token !== HOME_FLAG && !inline) {
      rest.push(token);
      continue;
    }

    if (flag !== undefined) throw new UsageError(`${HOME_FLAG} can only be provided once`);
    const value = inline ? token.slice(HOME_FLAG.length + 1) : argv[index + 1];
    if (!value || (!inline && value.startsWith("-"))) {
      throw new UsageError(`${HOME_FLAG} needs a directory`, `Use ${HOME_FLAG} <absolute path>`);
    }
    flag = value;
    if (!inline) index++;
  }

  return { flag, rest };
}

function absoluteHome(value: string, source: string): string {
  if (!isAbsolute(value)) throw new UsageError(`${source} must be an absolute path: ${value}`, HOME_HINT);
  return resolve(value);
}

function ancestors(directory: string): string[] {
  const parent = dirname(directory);
  return parent === directory ? [directory] : [directory, ...ancestors(parent)];
}

function isHome(directory: string): boolean {
  try {
    return statSync(join(directory, CONFIG_FILE)).isFile();
  } catch {
    return false;
  }
}

function sameDirectory(left: string, right: string): boolean {
  if (resolve(left) === resolve(right)) return true;
  try {
    const a = statSync(left);
    const b = statSync(right);
    return a.dev === b.dev && a.ino === b.ino;
  } catch {
    return false;
  }
}

export function recordedRunnerNames(home: string): string[] | undefined {
  const config = readHomeConfig(home);
  if (!config) return undefined;
  const runners: unknown[] = Array.isArray(config.runners) ? config.runners : [];
  return runners.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { id, name } = entry as { id?: unknown; name?: unknown };
    return [id, name].filter((value): value is string => typeof value === "string");
  });
}

function countState(home: string): OtherHome["counts"] {
  const config = readHomeConfig(home);
  if (!config) return undefined;
  const { profiles, runners } = config;
  return {
    profiles: typeof profiles === "object" && profiles !== null ? Object.keys(profiles).length : 0,
    runners: Array.isArray(runners) ? runners.length : 0,
  };
}

function readHomeConfig(home: string): { profiles?: unknown; runners?: unknown } | undefined {
  try {
    const config: unknown = JSON.parse(readFileSync(join(home, CONFIG_FILE), "utf-8"));
    return typeof config === "object" && config !== null ? config : undefined;
  } catch {
    return undefined;
  }
}

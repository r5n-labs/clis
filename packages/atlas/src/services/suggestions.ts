import { existsSync } from "node:fs";
import { Exit, type SuggestContext, type Suggestion } from "@r5n/cli-core";
import type { AtlasCliState, LoadedAtlasConfig } from "../types";
import { canonicalPath } from "../utils";
import { loadAtlasConfig, resolveExportFile } from "./config";

const MAX_SUGGESTIONS = 3;
const MAX_NAMED_PROFILES = 3;
const PLAIN_NAME = /^[A-Za-z0-9:._/@-]+$/;
const OPTION_PREFIX = "-";

const LIST_PROFILES = "atlas profiles";
const INIT_HERE: Suggestion = { command: "atlas init", reason: "Creates .atlas/config.json in this directory" };
const INIT_GLOBAL: Suggestion = {
  command: "atlas init --global",
  reason: "Creates ~/.atlas/config.json, shared by every project",
};
const INIT_PROJECT: Suggestion = { command: "atlas init", reason: "Adds project profiles in this directory" };
const UNUSABLE_CONFIG: Suggestion = {
  command: LIST_PROFILES,
  reason: "Shows why the Atlas config here cannot be used",
};

export function suggestAtlasCommands(context: SuggestContext<AtlasCliState>): Suggestion[] {
  const loaded = loadUsableConfig(context.cwd);
  const suggestions = loaded === undefined ? [UNUSABLE_CONFIG] : suggestionsFor(loaded);
  return suggestions.slice(0, MAX_SUGGESTIONS);
}

function loadUsableConfig(cwd: string): LoadedAtlasConfig | undefined {
  try {
    return loadAtlasConfig({ cwd });
  } catch (error) {
    if (error instanceof Exit) return undefined;
    throw error;
  }
}

function suggestionsFor(loaded: LoadedAtlasConfig): Suggestion[] {
  const configPath = loaded.projectPath ?? loaded.globalPath;
  const inHome = canonicalPath(loaded.cwd) === canonicalPath(loaded.home);
  if (configPath === undefined) return inHome ? [INIT_GLOBAL] : [INIT_HERE, INIT_GLOBAL];

  const { profiles } = loaded.config;
  const names = Object.keys(profiles).sort();
  if (names.length === 0) return [{ command: LIST_PROFILES, reason: `No profiles yet; add them to ${configPath}` }];

  const defaults = [...new Set(loaded.config.defaults?.profiles ?? [])];
  const missing = defaults.find((name) => !Object.hasOwn(profiles, name));
  if (missing !== undefined) {
    return [{ command: LIST_PROFILES, reason: `Default profile ${missing} is not defined in any config` }];
  }

  const usable = defaults.length > 0 ? withDefaults(loaded, names, defaults) : withoutDefaults(names);
  return loaded.projectPath === undefined && !inHome ? [...usable, INIT_PROJECT] : usable;
}

function withDefaults(loaded: LoadedAtlasConfig, names: readonly string[], defaults: readonly string[]): Suggestion[] {
  const extra = names.find((name) => !defaults.includes(name));
  const exportFile = loaded.config.defaults?.exportFile === undefined ? undefined : resolveExportFile(loaded);
  const runExtra = extra === undefined ? [] : [{ command: runWith(extra), reason: `Adds ${extra} to the defaults` }];
  const exportDefaults =
    exportFile === undefined || existsSync(exportFile)
      ? []
      : [{ command: "atlas export", reason: `Writes ${exportFile}, which does not exist yet` }];

  return [
    { command: "atlas run <command>", reason: `Runs a command with the defaults: ${nameList(defaults)}` },
    ...runExtra,
    ...exportDefaults,
  ];
}

function withoutDefaults(names: readonly string[]): Suggestion[] {
  const [first = ""] = names;
  return [
    { command: runWith(first), reason: `No default profiles; available: ${nameList(names)}` },
    { command: LIST_PROFILES, reason: "Lists every profile and the config it comes from" },
  ];
}

function runWith(profile: string): string {
  const quoted = PLAIN_NAME.test(profile) ? profile : `'${profile.replaceAll("'", "'\\''")}'`;
  const option = profile.startsWith(OPTION_PREFIX) ? `--profile=${quoted}` : `-p ${quoted}`;
  return `atlas run ${option} <command>`;
}

function nameList(names: readonly string[]): string {
  const sorted = names.toSorted();
  const shown = sorted.slice(0, MAX_NAMED_PROFILES).join(", ");
  const more = sorted.length - MAX_NAMED_PROFILES;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

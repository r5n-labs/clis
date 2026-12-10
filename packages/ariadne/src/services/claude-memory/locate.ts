import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import { SUGGEST_MAX_FILE_BYTES } from "../read-caps";

export type MemoryVia = "project" | "project-prefix" | "project-dir-name" | "user-setting" | "from";
export type MemoryLocation = {
  directory: string | null;
  via: MemoryVia | null;
  shared: boolean;
  looked: string[];
  notes: string[];
};
export type LocateInput = {
  mainCheckout: string;
  root: string;
  environment: NodeJS.ProcessEnv;
  from?: string;
  cwd?: string;
};

type Candidate = { path: string; via: MemoryVia; shared: boolean };

export const CLAUDE_PROJECTS_MAX_ENTRIES = 4096;
export const MEMORY_SETTING = "autoMemoryDirectory";

const CONFIG_VARIABLE = "CLAUDE_CONFIG_DIR";
const PROJECT_NAME_VARIABLE = "CLAUDE_CODE_PROJECT_DIR_NAME";
const PROJECT_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const NON_ALPHANUMERIC = /[^A-Za-z0-9]/g;
const PROJECT_NAME_LIMIT = 200;
const USER_DIRECTORY = ".claude";
const SETTINGS_FILE = "settings.json";
const PROJECTS_DIRECTORY = "projects";
const MEMORY_DIRECTORY = "memory";
const HOME_PREFIX = "~/";
const REPOSITORY_SETTINGS = [".claude/settings.json", ".claude/settings.local.json"] as const;

export function locateClaudeMemory(input: LocateInput): MemoryLocation {
  const looked: string[] = [];
  const notes: string[] = [];
  const found = (candidate: Candidate): MemoryLocation | null => {
    looked.push(candidate.path);
    return isDirectoryAt(candidate.path)
      ? { directory: candidate.path, looked, notes, shared: candidate.shared, via: candidate.via }
      : null;
  };
  if (input.from !== undefined) {
    const located = found({ path: resolve(input.cwd ?? input.root, input.from), shared: false, via: "from" });
    return located ?? missing(looked, notes);
  }
  repositorySettingNotes(input, notes);
  const { environment } = input;
  const config = configDirectory(environment);
  const fromSetting = userSettingDirectory(environment, config, notes);
  const ordered: Candidate[] = [
    ...(fromSetting === null ? [] : [{ path: fromSetting, shared: true, via: "user-setting" as const }]),
    ...projectNameCandidate(environment),
  ];
  for (const candidate of ordered) {
    const located = found(candidate);
    if (located !== null) return located;
  }
  const name = encodedProjectName(input.mainCheckout);
  const exact = found({ path: memoryOf(config, name), shared: false, via: "project" });
  if (exact !== null) return exact;
  if (name.length <= PROJECT_NAME_LIMIT) return missing(looked, notes);
  const prefixed = prefixMatch(config, name);
  if (prefixed === null) return missing(looked, notes);
  const located = found({ path: memoryOf(config, prefixed), shared: true, via: "project-prefix" });
  if (located === null) return missing(looked, notes);
  notes.push(
    `ari matched ${located.directory} by the first ${PROJECT_NAME_LIMIT} characters of this repository's path; check that its files belong to this repository before you import them`,
  );
  return located;
}

export function encodedProjectName(path: string): string {
  return path.replace(NON_ALPHANUMERIC, "-");
}

export function homeOf(environment: NodeJS.ProcessEnv): string {
  const home = environment.HOME;
  return home !== undefined && home.length > 0 ? home : homedir();
}

function configDirectory(environment: NodeJS.ProcessEnv): string {
  const configured = environment[CONFIG_VARIABLE];
  return configured !== undefined && configured.length > 0 ? configured : join(homeOf(environment), USER_DIRECTORY);
}

function memoryOf(config: string, name: string): string {
  return join(config, PROJECTS_DIRECTORY, name, MEMORY_DIRECTORY);
}

function projectNameCandidate(environment: NodeJS.ProcessEnv): Candidate[] {
  const configured = environment[CONFIG_VARIABLE];
  const name = environment[PROJECT_NAME_VARIABLE];
  if (configured === undefined || configured.length === 0 || name === undefined) return [];
  if (!PROJECT_NAME_PATTERN.test(name)) return [];
  return [{ path: memoryOf(configured, name), shared: true, via: "project-dir-name" }];
}

function userSettingDirectory(environment: NodeJS.ProcessEnv, config: string, notes: string[]): string | null {
  const path = join(config, SETTINGS_FILE);
  const value = settingIn(path, notes);
  if (value === null) return null;
  if (isAbsolute(value)) return value;
  if (value.startsWith(HOME_PREFIX)) return join(homeOf(environment), value.slice(HOME_PREFIX.length));
  notes.push(`${path} sets ${MEMORY_SETTING} to a path that is neither absolute nor starts with ~/, so ari ignores it`);
  return null;
}

function repositorySettingNotes(input: LocateInput, notes: string[]): void {
  const bases = [input.root, input.mainCheckout].filter((base, index, all) => all.indexOf(base) === index);
  for (const base of bases) {
    for (const file of REPOSITORY_SETTINGS) {
      const path = join(base, file);
      if (settingIn(path, notes) === null) continue;
      notes.push(
        `${path} sets ${MEMORY_SETTING}; ari does not follow a directory that a repository names, so pass --from <dir> to read it`,
      );
    }
  }
}

function settingIn(path: string, notes: string[]): string | null {
  const text = settingsText(path, notes);
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    notes.push(`${path} is not valid JSON (${errorMessage(error)}), so ari ignores it`);
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const value = (parsed as Record<string, unknown>)[MEMORY_SETTING];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function settingsText(path: string, notes: string[]): string | null {
  try {
    if (!existsSync(path)) return null;
    const stats = statSync(path);
    if (!stats.isFile()) return null;
    if (stats.size > SUGGEST_MAX_FILE_BYTES) {
      notes.push(`${path} is over ${SUGGEST_MAX_FILE_BYTES} bytes, so ari ignores it`);
      return null;
    }
    return readFileSync(path, "utf8");
  } catch (error) {
    notes.push(`${path} cannot be read (${errorMessage(error)}), so ari ignores it`);
    return null;
  }
}

function prefixMatch(config: string, name: string): string | null {
  const projects = join(config, PROJECTS_DIRECTORY);
  let entries: string[];
  try {
    entries = readdirSync(projects);
  } catch {
    return null;
  }
  if (entries.length > CLAUDE_PROJECTS_MAX_ENTRIES) return null;
  const prefix = name.slice(0, PROJECT_NAME_LIMIT);
  const matches = entries.filter((entry) => entry.startsWith(prefix));
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function isDirectoryAt(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function missing(looked: string[], notes: string[]): MemoryLocation {
  return { directory: null, looked, notes, shared: false, via: null };
}

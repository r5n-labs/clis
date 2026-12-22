import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { record, string } from "banditypes";
import { codexHome, geminiHome, type UserEnvironment, userState } from "../integrations/user-paths";
import { HOOK_ADAPTERS } from "./adapters";
import { agentHooksInstalled } from "./install";
import { fieldOf } from "./payload";
import { canonicalPath, inside } from "./projects";
import { ariStateAbove, repositoryRootOf } from "./session-start";
import { isJsonObject, parseJsonObject, readState, writeAtomically } from "./settings-file";
import type { HookAdapter, HookPayload } from "./types";

export type UserAnswer = "answer" | "aside" | "unsure";

type HooksLoad = "yes" | "no" | "unknown";
type FolderRule = { path: string; trusted: boolean };

const SCOPE_VARIABLE = "ARI_HOOK_SCOPE";
const USER_SCOPE = "user";
const CURSOR_FIELDS = ["workspace_roots", "cursor_version"];
const CLAUDE_READERS: ReadonlySet<string> = new Set(["cursor", "copilot"]);
const ALWAYS_LOADS: ReadonlySet<string> = new Set(["claude", "cursor", "copilot"]);
export const SEEN_FILE = "seen.json";
const SEEN_INTERVAL_MILLISECONDS = 3_600_000;
const CODEX_CONFIG = "config.toml";
const CODEX_TRUSTED = "trusted";
const GEMINI_SETTINGS = "settings.json";
const GEMINI_FOLDERS = "trustedFolders.json";
const GEMINI_FOLDERS_VARIABLE = "GEMINI_CLI_TRUSTED_FOLDERS_PATH";
const GEMINI_TRUST_VARIABLE = "GEMINI_CLI_TRUST_WORKSPACE";
const GEMINI_RESTRICTED_VARIABLE = "GEMINI_RESTRICTED_MODE";
const TRUST_FOLDER = "TRUST_FOLDER";
const TRUST_PARENT = "TRUST_PARENT";
const DO_NOT_TRUST = "DO_NOT_TRUST";
const seenSchema = record(string());

export function userScope(env: UserEnvironment = process.env): boolean {
  return env[SCOPE_VARIABLE] === USER_SCOPE;
}

export function userHost(adapter: HookAdapter, payload: HookPayload): HookAdapter {
  const fromCursor = CURSOR_FIELDS.some((field) => fieldOf(payload, field) !== undefined);
  return fromCursor ? adapterNamed("cursor") : adapter;
}

export function userAnswer(host: HookAdapter, cwd: string, env: UserEnvironment = process.env): UserAnswer {
  const directory = canonicalPath(cwd);
  const root = repositoryRootOf(directory);
  if (root === null) return "answer";
  const readers = CLAUDE_READERS.has(host.name) ? [host, adapterNamed("claude")] : [host];
  if (!readers.some((reader) => registered(root, reader))) return "answer";
  const load = projectHooksLoad(host, [directory, cwd, root], env);
  return load === "no" ? "answer" : load === "yes" ? "aside" : "unsure";
}

export function readSeen(env: UserEnvironment = process.env): Record<string, string> {
  return readState(join(userState(env), SEEN_FILE), (value) => seenSchema(value), {});
}

export function markSeen(host: HookAdapter, cwd: string, env: UserEnvironment = process.env, now = new Date()): void {
  try {
    if (!ariStateAbove(canonicalPath(cwd))) return;
    const path = join(userState(env), SEEN_FILE);
    const seen = readSeen(env);
    const last = Date.parse(seen[host.name] ?? "");
    if (!Number.isNaN(last) && now.getTime() - last < SEEN_INTERVAL_MILLISECONDS) return;
    writeAtomically(path, `${JSON.stringify({ ...seen, [host.name]: now.toISOString() })}\n`);
  } catch {
    return;
  }
}

function adapterNamed(name: string): HookAdapter {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === name);
  if (adapter === undefined) throw new Error(`ari has no ${name} adapter`);
  return adapter;
}

function registered(root: string, adapter: HookAdapter): boolean {
  try {
    return agentHooksInstalled(root, adapter);
  } catch {
    return false;
  }
}

function projectHooksLoad(host: HookAdapter, directories: readonly string[], env: UserEnvironment): HooksLoad {
  if (ALWAYS_LOADS.has(host.name)) return "yes";
  const [directory = ""] = directories;
  if (host.name === "codex") return codexLoads(directories, env);
  if (host.name === "gemini") return geminiLoads(directory, env);
  return "unknown";
}

function codexLoads(directories: readonly string[], env: UserEnvironment): HooksLoad {
  const path = join(codexHome(env), CODEX_CONFIG);
  if (!existsSync(path)) return "no";
  const config = attempt(() => Bun.TOML.parse(readFileSync(path, "utf8")));
  if (config === undefined) return "unknown";
  const projects = fieldOf(config, "projects");
  const keys = [...new Set(directories.flatMap((directory) => [canonicalPath(directory), directory]))];
  const entry = keys.map((key) => fieldOf(projects, key)).find((value) => value !== undefined);
  return fieldOf(entry, "trust_level") === CODEX_TRUSTED ? "yes" : "no";
}

function geminiLoads(directory: string, env: UserEnvironment): HooksLoad {
  if (env[GEMINI_TRUST_VARIABLE] === "false" || env[GEMINI_RESTRICTED_VARIABLE] === "true") return "no";
  if (env[GEMINI_TRUST_VARIABLE] === "true") return "yes";
  const settings = jsonFile(join(geminiHome(env), GEMINI_SETTINGS));
  if (settings === undefined) return "unknown";
  if (fieldOf(fieldOf(fieldOf(settings, "security"), "folderTrust"), "enabled") === false) return "yes";
  const custom = env[GEMINI_FOLDERS_VARIABLE];
  const rules = jsonFile(custom === undefined || custom.length === 0 ? join(geminiHome(env), GEMINI_FOLDERS) : custom);
  if (rules === undefined || rules === null) return "unknown";
  const matching = folderRules(rules)
    .filter((rule) => inside(rule.path, directory) !== null)
    .sort((left, right) => right.path.length - left.path.length);
  const [longest] = matching;
  if (longest === undefined) return "unknown";
  return longest.trusted ? "yes" : "no";
}

function folderRules(rules: Record<string, unknown>): FolderRule[] {
  return Object.entries(rules).flatMap(([path, level]): FolderRule[] => {
    if (level === TRUST_FOLDER) return [{ path: canonicalPath(path), trusted: true }];
    if (level === TRUST_PARENT) return [{ path: canonicalPath(dirname(path)), trusted: true }];
    if (level === DO_NOT_TRUST) return [{ path: canonicalPath(path), trusted: false }];
    return [];
  });
}

function jsonFile(path: string): Record<string, unknown> | null | undefined {
  if (!existsSync(path)) return null;
  const value = attempt(() => parseJsonObject(path, readFileSync(path, "utf8")));
  return isJsonObject(value) ? value : undefined;
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { ARGUS_DIR } from "../constants";
import type { ArgusConfig, LoadedConfig } from "./types";
import { parseConfig, record } from "./validation";

const ROOT_HINT = "Set root in the config to an existing directory, relative to the config file";

type ConfigDocument = { path: string; source: string; document: Record<string, unknown>; config: ArgusConfig };

export function readJson(path: string): unknown {
  return readJsonDocument(path).value;
}

function readJsonDocument(path: string): { source: string; value: unknown } {
  try {
    const source = readFileSync(path, "utf8");
    return { source, value: JSON.parse(source) };
  } catch (cause) {
    throw new Exit(`Cannot read valid JSON from ${path}`, undefined, FAILURE_EXIT_CODE, { cause });
  }
}

export function loadConfigDocument(configPath?: string): ConfigDocument {
  const path = configPath === undefined ? discoverConfig() : resolve(configPath);
  const { source, value } = readJsonDocument(path);
  try {
    const document = record(value, "config");
    return { path, source, document, config: parseConfig(document) };
  } catch (cause) {
    throw new Exit(`Invalid Argus config: ${path}`, "Fix the field named below", FAILURE_EXIT_CODE, { cause });
  }
}

export function loadConfig(configPath?: string): LoadedConfig {
  const { path, config } = loadConfigDocument(configPath);
  const resolved = resolve(dirname(path), config.root);
  let root: string;
  try {
    root = realpathSync(resolved);
  } catch (cause) {
    throw new Exit(`Project root does not exist: ${resolved}`, ROOT_HINT, FAILURE_EXIT_CODE, { cause });
  }
  if (statSync(root, { throwIfNoEntry: false })?.isDirectory() !== true)
    throw new Exit(`Project root is not a directory: ${root}`, ROOT_HINT);
  return { config, path, root, stateDir: dirname(path) };
}

export function findConfig(start: string): string | undefined {
  let current = resolve(start);
  while (true) {
    const path = join(current, ARGUS_DIR, "config.json");
    if (existsSync(path)) return path;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function discoverConfig(): string {
  const path = findConfig(process.cwd());
  if (path === undefined) throw new Exit("No Argus config found", "Run 'argus init' or pass --config <path>");
  return path;
}

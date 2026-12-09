import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isJsonObject, type JsonObject } from "../hooks/settings-file";
import { CLAUDE_USER_MCP_REMOVAL, holdsAriServer } from "./mcp";

export type ClaudeStateServer = { file: string; project: string | null; fix: string };

const STATE_FILE = ".claude.json";
const CONFIG_DIRECTORY_VARIABLE = "CLAUDE_CONFIG_DIR";
const PROJECTS_KEY = "projects";
const LOCAL_REMOVAL = "claude mcp remove --scope local ari";

export function claudeStateServers(environment: NodeJS.ProcessEnv = process.env): ClaudeStateServer[] {
  return stateFiles(environment).flatMap((file) => {
    const state = readState(file);
    if (state === null) return [];
    const user: ClaudeStateServer[] = holdsAriServer(state)
      ? [{ file, fix: CLAUDE_USER_MCP_REMOVAL, project: null }]
      : [];
    const projects = isJsonObject(state[PROJECTS_KEY]) ? state[PROJECTS_KEY] : {};
    const local = Object.entries(projects).flatMap(([project, settings]) =>
      isJsonObject(settings) && holdsAriServer(settings)
        ? [{ file, fix: `run '${LOCAL_REMOVAL}' in ${project}`, project }]
        : [],
    );
    return [...user, ...local];
  });
}

export function claudeStateFixes(servers: readonly ClaudeStateServer[]): string[] {
  return [...new Set(servers.map((server) => server.fix))];
}

function stateFiles(environment: NodeJS.ProcessEnv): string[] {
  const configured = environment[CONFIG_DIRECTORY_VARIABLE];
  const files = [join(homedir(), STATE_FILE), ...(configured ? [join(configured, STATE_FILE)] : [])];
  return [...new Set(files)];
}

function readState(file: string): JsonObject | null {
  try {
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isJsonObject(value) ? value : null;
  } catch {
    return null;
  }
}

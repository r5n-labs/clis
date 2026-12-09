import { isDeepStrictEqual } from "node:util";
import { Exit } from "@r5n/cli-core";
import { isJsonObject, type JsonObject, jsonObjectText, parseJsonObject } from "../hooks/settings-file";
import type { RemovableFile } from "../integrations/managed-file";
import type { InstallScope, ScopeBase } from "../integrations/scope";
import { hasTomlBlock, withoutTomlBlock } from "./toml-block";

export type LegacyMcpTarget = {
  agent: string;
  label: string;
  format: "json" | "toml";
  project: string;
  user: string | null;
};

export const MCP_RECEIPTS = "mcp.json";
export const CLAUDE_USER_MCP_REMOVAL = "claude mcp remove --scope user ari";

const SERVER_NAME = "ari";
const SERVER_COMMAND = "ari";
const SERVER_ARGS = ["mcp", "serve"];
const SERVERS_KEY = "mcpServers";

export const LEGACY_MCP_TARGETS: readonly LegacyMcpTarget[] = [
  { agent: "claude", format: "json", label: "Claude Code", project: ".mcp.json", user: null },
  { agent: "codex", format: "toml", label: "Codex CLI", project: ".codex/config.toml", user: ".codex/config.toml" },
  {
    agent: "gemini",
    format: "json",
    label: "Gemini CLI",
    project: ".gemini/settings.json",
    user: ".gemini/settings.json",
  },
  { agent: "cursor", format: "json", label: "Cursor", project: ".cursor/mcp.json", user: ".cursor/mcp.json" },
];

export function legacyMcpTarget(agent: string): LegacyMcpTarget | undefined {
  return LEGACY_MCP_TARGETS.find((target) => target.agent === agent);
}

export function legacyMcpPath(target: LegacyMcpTarget, scope: InstallScope): string | null {
  return target[scope];
}

export function legacyMcpFile(target: LegacyMcpTarget, scope: ScopeBase): RemovableFile | null {
  const file = target[scope.scope];
  if (file === null) return null;
  const base = { base: scope.base, file, receipts: { directory: scope.receipts, store: MCP_RECEIPTS } };
  if (target.format === "toml") {
    return { ...base, managed: hasTomlBlock, remove: (text) => withoutTomlBlock(file, text) };
  }
  return {
    ...base,
    managed: (text) => text !== null && isAriServer(serversOf(file, parseJsonObject(file, text))[SERVER_NAME]),
    remove: (text) => {
      const { [SERVERS_KEY]: _, ...settings } = parseJsonObject(file, text);
      const { [SERVER_NAME]: __, ...others } = serversOf(file, parseJsonObject(file, text));
      return jsonObjectText(text, Object.keys(others).length === 0 ? settings : { ...settings, [SERVERS_KEY]: others });
    },
  };
}

export function holdsAriServer(settings: JsonObject): boolean {
  const servers = settings[SERVERS_KEY];
  return isJsonObject(servers) && isAriServer(servers[SERVER_NAME]);
}

export function isAriServer(value: unknown): boolean {
  if (!isJsonObject(value) || value.command !== SERVER_COMMAND || !Array.isArray(value.args)) return false;
  return isDeepStrictEqual(value.args.slice(0, SERVER_ARGS.length), SERVER_ARGS);
}

function serversOf(file: string, settings: JsonObject): JsonObject {
  const servers = settings[SERVERS_KEY] ?? {};
  if (isJsonObject(servers)) return servers;
  throw new Exit(`${file} has a "${SERVERS_KEY}" value that is not an object`, `Fix ${file}`);
}

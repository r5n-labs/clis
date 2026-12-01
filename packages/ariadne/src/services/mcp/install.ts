import { isDeepStrictEqual } from "node:util";
import { Exit } from "@r5n/cli-core";
import { editJson } from "../hooks/json-edit";
import { type InstallAction, isJsonObject, type JsonObject, parseJsonObject } from "../hooks/settings-file";
import { installManagedFile, type ManagedFile, managedState, uninstallManagedFile } from "../integrations/managed-file";
import {
  displayPath,
  type InstallScope,
  type IntegrationTarget,
  requireTarget,
  type ScopeBase,
  type ScopedFile,
} from "../integrations/scope";
import { hasTomlBlock, type TomlBlock, withoutTomlBlock, withTomlBlock } from "./toml-block";

export type McpChange = { agent: string; scope: InstallScope; file: string; action: InstallAction; server: string };
export type McpAgentSummary = { agent: string; label: string; files: ScopedFile[] };

export type McpTarget = IntegrationTarget & { format: "json" | "toml"; entry: JsonObject; userHint: string | null };

const SERVER_NAME = "ari";
const SERVER_COMMAND = "ari";
const SERVER_ARGS = ["mcp", "serve"];
const SERVERS_KEY = "mcpServers";
const RECEIPTS_STORE = "mcp.json";
const TOOL_TIMEOUT_SECONDS = 900;
const MILLISECONDS_PER_SECOND = 1000;
const JSON_INDENT = 2;
const STDIO_SERVER = { command: SERVER_COMMAND, args: SERVER_ARGS };

export const MCP_TARGETS: readonly McpTarget[] = [
  {
    agent: "claude",
    entry: STDIO_SERVER,
    format: "json",
    label: "Claude Code",
    project: ".mcp.json",
    user: null,
    userHint: `Claude Code keeps user-scope servers in its own state file; run 'claude mcp add --scope user ${SERVER_NAME} -- ${SERVER_COMMAND} ${SERVER_ARGS.join(" ")}'`,
  },
  {
    agent: "codex",
    entry: { ...STDIO_SERVER, tool_timeout_sec: TOOL_TIMEOUT_SECONDS },
    format: "toml",
    label: "Codex CLI",
    project: ".codex/config.toml",
    user: ".codex/config.toml",
    userHint: null,
  },
  {
    agent: "gemini",
    entry: { ...STDIO_SERVER, timeout: TOOL_TIMEOUT_SECONDS * MILLISECONDS_PER_SECOND },
    format: "json",
    label: "Gemini CLI",
    project: ".gemini/settings.json",
    user: ".gemini/settings.json",
    userHint: null,
  },
  {
    agent: "cursor",
    entry: { type: "stdio", ...STDIO_SERVER },
    format: "json",
    label: "Cursor",
    project: ".cursor/mcp.json",
    user: ".cursor/mcp.json",
    userHint: null,
  },
];

export function mcpTarget(name: string): McpTarget {
  return requireTarget(MCP_TARGETS, name, "MCP");
}

export function mcpManagedFile(target: McpTarget, scope: ScopeBase): ManagedFile {
  return managedFile(target, scope);
}

export function installMcp(target: McpTarget, scope: ScopeBase): McpChange {
  const managed = managedFile(target, scope);
  return { ...describe(target, scope, managed.file), action: installManagedFile(managed) };
}

export function uninstallMcp(target: McpTarget, scope: ScopeBase): McpChange {
  const managed = managedFile(target, scope);
  return { ...describe(target, scope, managed.file), action: uninstallManagedFile(managed) };
}

export function mcpSummaries(project: ScopeBase, user: ScopeBase): McpAgentSummary[] {
  return MCP_TARGETS.map((target) => ({
    agent: target.agent,
    files: [project, user].flatMap((scope) => {
      const file = target[scope.scope];
      if (file === null) return [];
      const installed = managedState(managedFile(target, scope));
      return [{ file: displayPath(scope.scope, file), installed, scope: scope.scope }];
    }),
    label: target.label,
  }));
}

function describe(target: McpTarget, scope: ScopeBase, file: string): Omit<McpChange, "action"> {
  return { agent: target.agent, file: displayPath(scope.scope, file), scope: scope.scope, server: SERVER_NAME };
}

function managedFile(target: McpTarget, scope: ScopeBase): ManagedFile {
  const file = target[scope.scope];
  if (file === null) {
    throw new Exit(
      `ari does not write ${target.label}'s ${scope.scope}-scope MCP configuration`,
      target.userHint ?? "",
    );
  }
  const receipts = { directory: scope.receipts, store: RECEIPTS_STORE };
  const base = { base: scope.base, file, receipts };
  return target.format === "toml" ? { ...base, ...tomlEdits(target, file) } : { ...base, ...jsonEdits(target, file) };
}

function tomlEdits(target: McpTarget, file: string): Pick<ManagedFile, "install" | "managed" | "remove"> {
  const block: TomlBlock = {
    file,
    lines: [`[mcp_servers.${SERVER_NAME}]`, ...tomlEntries(target.entry)],
    table: ["mcp_servers", SERVER_NAME],
    value: target.entry,
  };
  return {
    install: (text) => withTomlBlock(text, block),
    managed: hasTomlBlock,
    remove: (text) => withoutTomlBlock(file, text),
  };
}

function jsonEdits(target: McpTarget, file: string): Pick<ManagedFile, "install" | "managed" | "remove"> {
  const serversOf = (settings: JsonObject): JsonObject => {
    const servers = settings[SERVERS_KEY] ?? {};
    if (isJsonObject(servers)) return servers;
    throw new Exit(`${file} has a "${SERVERS_KEY}" value that is not an object`, `Fix ${file}`);
  };
  const render = (text: string | null, value: JsonObject): string =>
    text === null ? `${JSON.stringify(value, null, JSON_INDENT)}\n` : editJson(text, value);
  return {
    install: (text) => {
      const settings = text === null ? {} : parseJsonObject(file, text);
      const servers = serversOf(settings);
      const existing = servers[SERVER_NAME];
      if (existing !== undefined && !isAriServer(existing)) {
        throw new Exit(
          `${file} already has an MCP server named "${SERVER_NAME}" that ari did not write`,
          `Rename or remove mcpServers.${SERVER_NAME} in ${file}, then run the command again`,
        );
      }
      const entry = { ...(isJsonObject(existing) ? existing : {}), ...target.entry };
      return render(text, { ...settings, [SERVERS_KEY]: { ...servers, [SERVER_NAME]: entry } });
    },
    managed: (text) => text !== null && isAriServer(serversOf(parseJsonObject(file, text))[SERVER_NAME]),
    remove: (text) => {
      const { [SERVERS_KEY]: _, ...settings } = parseJsonObject(file, text);
      const { [SERVER_NAME]: __, ...others } = serversOf(parseJsonObject(file, text));
      return render(text, Object.keys(others).length === 0 ? settings : { ...settings, [SERVERS_KEY]: others });
    },
  };
}

function tomlEntries(entry: JsonObject): string[] {
  const { args, command, ...rest } = entry;
  return Object.entries({ command, args, ...rest }).map(([key, value]) => `${key} = ${tomlValue(value)}`);
}

function tomlValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(", ")}]`;
  return typeof value === "number" ? String(value) : JSON.stringify(value);
}

function isAriServer(value: unknown): boolean {
  if (!isJsonObject(value) || value.command !== SERVER_COMMAND || !Array.isArray(value.args)) return false;
  return isDeepStrictEqual(value.args.slice(0, SERVER_ARGS.length), SERVER_ARGS);
}

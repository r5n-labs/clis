import { isJsonObject } from "../hooks/settings-file";
import { errorDocument } from "./errors";
import type { McpTool } from "./tools";

export type ServerInfo = { name: string; title: string; version: string };
export type McpReply = { kind: "now"; message: object | null } | { kind: "queued"; run: () => Promise<object> };
export type McpServerOptions = {
  info: ServerInfo;
  instructions: string;
  tools: readonly McpTool[];
  root: () => Promise<string>;
};
export type McpServer = { receive(line: string): McpReply };

type RequestId = string | number;
type Params = Record<string, unknown>;
type Era = { kind: "modern"; version: string } | { kind: "legacy"; version: string };
type Request = { id: RequestId; method: string; params: Params };

export const MODERN_VERSIONS: readonly string[] = ["2026-07-28"];
export const LEGACY_VERSIONS: readonly string[] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const JSON_RPC = "2.0";
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;
const META = "_meta";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const COMPLETE = "complete";
const CACHE_TTL_MS = 3_600_000;
const CACHE_SCOPE = "public";
const FIRST_STRUCTURED_VERSION = "2025-06-18";
const TOOL_CAPABILITIES = { tools: { listChanged: false } };
const SUPPORTED_VERSIONS = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

export function createMcpServer(options: McpServerOptions): McpServer {
  const session: { legacy: string | null } = { legacy: null };

  const receive = (line: string): McpReply => {
    const parsed = parseLine(line);
    if ("error" in parsed) return now(parsed.error);
    const message = parsed.value;
    const response = !("method" in message) && ("result" in message || "error" in message);
    if (!("id" in message) || response) return now(null);
    const request = requestOf(message);
    if ("error" in request) return now(request.error);
    const { id, method, params } = request.value;
    const legacyRequest = !hasModernMeta(params);
    if (legacyRequest && method === "initialize") return now(initialize(id, params));
    if (legacyRequest && method === "ping") return now(success(id, {}));
    const era = eraOf(id, params, session.legacy);
    if ("error" in era) return now(era.error);
    switch (method) {
      case "server/discover":
        return era.value.kind === "modern" ? now(result(id, era.value, discover())) : now(notFound(id, method));
      case "tools/list":
        return now(result(id, era.value, toolList(era.value)));
      case "tools/call":
        return callTool(id, era.value, params);
      default:
        return now(notFound(id, method));
    }
  };

  const initialize = (id: RequestId, params: Params): object => {
    const requested = params.protocolVersion;
    const version =
      typeof requested === "string" && LEGACY_VERSIONS.includes(requested) ? requested : (LEGACY_VERSIONS[0] ?? "");
    session.legacy = version;
    const { info, instructions } = options;
    return success(id, { capabilities: TOOL_CAPABILITIES, instructions, protocolVersion: version, serverInfo: info });
  };

  const discover = (): object => ({
    cacheScope: CACHE_SCOPE,
    capabilities: TOOL_CAPABILITIES,
    instructions: options.instructions,
    supportedVersions: SUPPORTED_VERSIONS,
    ttlMs: CACHE_TTL_MS,
  });

  const toolList = (era: Era): object => {
    const tools = options.tools.map(({ annotations, description, inputSchema, name, title }) => ({
      annotations,
      description,
      inputSchema,
      name,
      title,
    }));
    return era.kind === "modern" ? { cacheScope: CACHE_SCOPE, tools, ttlMs: CACHE_TTL_MS } : { tools };
  };

  const callTool = (id: RequestId, era: Era, params: Params): McpReply => {
    const { arguments: args = {}, name } = params;
    if (typeof name !== "string") return now(failure(id, INVALID_PARAMS, "tools/call needs a tool name"));
    const tool = options.tools.find((candidate) => candidate.name === name);
    if (tool === undefined) return now(failure(id, INVALID_PARAMS, `Unknown tool: ${name}`));
    if (!isJsonObject(args)) return now(failure(id, INVALID_PARAMS, "tools/call arguments must be an object"));
    const run = async (): Promise<object> => {
      try {
        const reported = await tool.call(await options.root(), args);
        return result(id, era, toolResult(era, reported.data, reported.failed));
      } catch (error) {
        return result(id, era, toolResult(era, errorDocument(error), true));
      }
    };
    return { kind: "queued", run: () => run().catch((error: unknown) => internal(id, error)) };
  };

  const result = (id: RequestId, era: Era, value: object): object => {
    if (era.kind === "legacy") return success(id, value);
    const meta = { [SERVER_INFO_KEY]: options.info };
    return success(id, { ...value, [META]: meta, resultType: COMPLETE });
  };

  return { receive };
}

function now(message: object | null): McpReply {
  return { kind: "now", message };
}

function toolResult(era: Era, data: unknown, failed: boolean): object {
  const content = [{ text: JSON.stringify(data, null, 2), type: "text" }];
  const structured = era.kind === "modern" || era.version >= FIRST_STRUCTURED_VERSION;
  return { content, isError: failed, ...(structured ? { structuredContent: data } : {}) };
}

function parseLine(line: string): { value: Params } | { error: object } {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { error: failure(null, PARSE_ERROR, "Parse error: each line must hold one JSON-RPC message") };
  }
  if (Array.isArray(value)) return { error: failure(null, INVALID_REQUEST, "JSON-RPC batches are not supported") };
  if (!isJsonObject(value)) return { error: failure(null, INVALID_REQUEST, "A JSON-RPC message must be an object") };
  return { value };
}

function requestOf(message: Params): { value: Request } | { error: object } {
  const { id, jsonrpc, method, params = {} } = message;
  const valid = typeof id === "string" || (typeof id === "number" && Number.isInteger(id));
  if (!valid) return { error: failure(null, INVALID_REQUEST, "A request id must be a string or an integer") };
  if (jsonrpc !== JSON_RPC || typeof method !== "string") {
    return { error: failure(id, INVALID_REQUEST, 'A request needs "jsonrpc": "2.0" and a method name') };
  }
  if (!isJsonObject(params)) return { error: failure(id, INVALID_PARAMS, "params must be an object") };
  return { value: { id, method, params } };
}

function hasModernMeta(params: Params): boolean {
  return isJsonObject(params[META]) && VERSION_KEY in params[META];
}

function eraOf(id: RequestId, params: Params, legacy: string | null): { value: Era } | { error: object } {
  const meta = params[META];
  if (isJsonObject(meta) && VERSION_KEY in meta) {
    const version = meta[VERSION_KEY];
    if (typeof version !== "string" || !MODERN_VERSIONS.includes(version)) {
      return { error: unsupported(id, version) };
    }
    if (!isJsonObject(meta[CAPABILITIES_KEY])) {
      return { error: failure(id, INVALID_PARAMS, `_meta needs "${CAPABILITIES_KEY}"`) };
    }
    return { value: { kind: "modern", version } };
  }
  if (legacy !== null) return { value: { kind: "legacy", version: legacy } };
  const message = `Missing _meta "${VERSION_KEY}"; clients of protocol ${LEGACY_VERSIONS[0]} and earlier send initialize first`;
  return { error: failure(id, INVALID_PARAMS, message) };
}

function unsupported(id: RequestId, requested: unknown): object {
  const data = { requested, supported: SUPPORTED_VERSIONS };
  return {
    error: { code: UNSUPPORTED_PROTOCOL_VERSION, data, message: "Unsupported protocol version" },
    id,
    jsonrpc: JSON_RPC,
  };
}

function notFound(id: RequestId, method: string): object {
  return failure(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
}

function internal(id: RequestId, error: unknown): object {
  return failure(id, INTERNAL_ERROR, `Internal error: ${error instanceof Error ? error.message : String(error)}`);
}

function success(id: RequestId, value: object): object {
  return { id, jsonrpc: JSON_RPC, result: value };
}

function failure(id: RequestId | null, code: number, message: string): object {
  return { error: { code, message }, id, jsonrpc: JSON_RPC };
}

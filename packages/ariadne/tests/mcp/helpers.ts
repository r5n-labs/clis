import { CLI_ENTRY, cliEnv } from "../helpers/cli";
import type { TestRepo } from "../helpers/git-repo";

export type RpcMessage = {
  id?: string | number | null;
  result?: Record<string, unknown> & { content?: { text: string }[]; isError?: boolean; structuredContent?: unknown };
  error?: { code: number; message: string; data?: unknown };
};
export type McpSession = { messages: RpcMessage[]; stdout: string; stderr: string; exitCode: number };

export const PINNED_TOOLS = [
  "ari_block",
  "ari_check",
  "ari_context",
  "ari_done",
  "ari_knowledge_search",
  "ari_list",
  "ari_new",
  "ari_next",
  "ari_note",
  "ari_ready",
  "ari_show",
  "ari_snapshot",
  "ari_snapshot_list",
  "ari_snapshot_show",
  "ari_start",
];

export const MODERN = "2026-07-28";
export const MODERN_META = {
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
  "io.modelcontextprotocol/protocolVersion": MODERN,
};

export async function mcpSession(
  repo: TestRepo,
  lines: readonly (object | string)[],
  cwd = repo.root,
  env: Record<string, string> = {},
): Promise<McpSession> {
  const input = lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n");
  const child = Bun.spawn([process.execPath, CLI_ENTRY, "mcp", "serve"], {
    cwd,
    env: { ...cliEnv(repo), ...env },
    stderr: "pipe",
    stdin: new TextEncoder().encode(`${input}\n`),
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const messages = stdout
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as RpcMessage);
  return { exitCode, messages, stderr, stdout };
}

export function modernCall(id: number, name: string, args: object = {}): object {
  return { id, jsonrpc: "2.0", method: "tools/call", params: { _meta: MODERN_META, arguments: args, name } };
}

export async function callTool<T>(
  repo: TestRepo,
  name: string,
  args: object = {},
  env: Record<string, string> = {},
): Promise<{ data: T; isError: boolean }> {
  const session = await mcpSession(repo, [modernCall(1, name, args)], repo.root, env);
  const [message] = session.messages;
  const result = message?.result;
  if (result === undefined) throw new Error(`${name} answered without a result: ${session.stdout} ${session.stderr}`);
  return { data: result.structuredContent as T, isError: result.isError === true };
}

export function byId(messages: readonly RpcMessage[], id: number | string): RpcMessage | undefined {
  return messages.find((message) => message.id === id);
}

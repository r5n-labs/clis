import { Exit } from "@r5n/cli-core";
import { AGENTS_FILE } from "../agents-md";
import { DETACHED_GIT_ENVIRONMENT } from "../git-environment";
import { gitHooksInstalled } from "../hooks/git";
import { agentHooksInstalled } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import { isJsonObject, type JsonObject, settingsText } from "../hooks/settings-file";
import { type InstallScope, type ScopeBase, scopeBase } from "../integrations/scope";
import { onInterrupt } from "../interrupts";
import { mcpManagedFile, mcpTarget } from "../mcp/install";
import { signalGroup } from "../process-group";
import { skillManagedFile, skillTarget } from "../skills/install";
import { SKILLS } from "../skills/registry";
import { SKILL_MARKER } from "../skills/template";
import { readConfig } from "../store";
import { installCommand } from "./commands";
import type { InstallCheck, TargetReport } from "./types";

export type SelfCheckOptions = { timeoutMs?: number; ari?: string | null };

const HANDSHAKE_TIMEOUT_MS = 5000;
const INSTALLED: ReadonlySet<string> = new Set(["created", "updated", "unchanged"]);
const PROTOCOL_VERSION = "2025-11-25";
const LIST_ID = 2;
const EXPECTED_TOOL = "ari_next";
const AGENT_KINDS: ReadonlySet<string> = new Set(["hooks", "mcp", "skill", "git"]);
const BLOCK_BEGIN = "<!-- ari:begin -->";
const CONFIG_FILE = ".ari/config.json";
const GIT_HOOKS = ".git/hooks";
export const INSTALL_HINT = "Install ari globally (bun add -g @r5n/ariadne), then run 'ari install' again";

export async function selfCheck(
  root: string,
  rows: readonly TargetReport[],
  options: SelfCheckOptions = {},
): Promise<InstallCheck[]> {
  const installed = rows.filter((row) => INSTALLED.has(row.action));
  const files = await Promise.all(uniqueFiles(installed).map((row) => checkInstalledFile(root, row)));
  if (!installed.some((row) => AGENT_KINDS.has(row.kind))) return files;
  const ari = options.ari === undefined ? Bun.which("ari") : options.ari;
  const server =
    ari !== null && installed.some((row) => row.kind === "mcp")
      ? [await checkMcpServer(ari, root, options.timeoutMs ?? HANDSHAKE_TIMEOUT_MS)]
      : [];
  return [checkAriOnPath(ari), ...server, ...files];
}

export function checkAriOnPath(ari: string | null): InstallCheck {
  return ari === null
    ? failed("ari on PATH", "ari is not on PATH, so agents cannot start it", INSTALL_HINT)
    : passed("ari on PATH", ari);
}

export function checkMcpServer(
  ari: string,
  root: string,
  timeoutMs: number = HANDSHAKE_TIMEOUT_MS,
): Promise<InstallCheck> {
  return handshake(ari, root, timeoutMs);
}

function uniqueFiles(rows: readonly TargetReport[]): TargetReport[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key =
      row.kind === "git" ? "git" : row.kind === "routing" ? "config:.ari/config.json" : `${row.kind}:${row.file}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function checkInstalledFile(root: string, row: TargetReport): Promise<InstallCheck> {
  const name = checkName(row);
  const file = row.kind === "routing" ? CONFIG_FILE : row.kind === "git" ? GIT_HOOKS : (row.file ?? "");
  try {
    const found = await contains(root, row);
    return found === null ? passed(name, describe(row, file)) : failed(name, `${file}: ${found}`, repairHint(row));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const hint = error instanceof Exit && error.hint !== undefined ? error.hint : `Fix ${file}`;
    return failed(name, error.message, hint);
  }
}

function repairHint(row: TargetReport): string {
  const command = installCommand(row);
  return command === null ? "Run 'ari install' again to repair it" : `Run '${command}' to repair it`;
}

export function checkName(row: Pick<TargetReport, "agent" | "kind" | "file">): string {
  switch (row.kind) {
    case "hooks":
      return `${row.agent} hooks`;
    case "mcp":
      return `${row.agent} MCP server`;
    case "skill":
      return `${row.agent} skill`;
    case "git":
      return "git hooks";
    case "config":
      return row.file === AGENTS_FILE ? "AGENTS.md block" : "configuration";
    case "routing":
      return "configuration";
  }
}

async function contains(root: string, row: TargetReport): Promise<string | null> {
  const agent = row.agent ?? "";
  switch (row.kind) {
    case "hooks":
      return agentHooksInstalled(root, hookAdapter(agent)) ? null : "has no ari hook entries";
    case "mcp": {
      const managed = mcpManagedFile(mcpTarget(agent), await scopeOf(root, row.scope));
      return managed.managed(settingsText(managed.base, managed.file)) ? null : "does not register the ari server";
    }
    case "skill": {
      const [target, base] = [skillTarget(agent), await scopeOf(root, row.scope)];
      const wrong = SKILLS.filter((skill) => {
        const managed = skillManagedFile(target, base, skill);
        const text = settingsText(managed.base, managed.file) ?? "";
        return !(text.startsWith(`---\nname: ${skill.name}\n`) && text.includes(SKILL_MARKER));
      }).map((skill) => skill.name);
      if (wrong.length === 0) return null;
      return wrong.length === 1 ? `${wrong.join("")} is not ari's skill` : `${wrong.join(", ")} are not ari's skills`;
    }
    case "git":
      return (await gitHooksInstalled(root)) ? null : "pre-commit and pre-push do not both run ari";
    case "config":
      if (row.file === AGENTS_FILE)
        return (settingsText(root, AGENTS_FILE) ?? "").includes(BLOCK_BEGIN) ? null : "has no ari block";
      readConfig(root);
      return null;
    case "routing":
      readConfig(root);
      return null;
  }
}

function describe(row: TargetReport, file: string): string {
  switch (row.kind) {
    case "hooks":
    case "mcp":
      return file;
    case "skill":
      return `${file} (${SKILLS.length} skills)`;
    case "git":
      return "pre-commit and pre-push run ari";
    case "config":
    case "routing":
      return row.file === AGENTS_FILE ? "AGENTS.md has the ari block" : `${CONFIG_FILE} is valid`;
  }
}

async function scopeOf(root: string, scope: InstallScope): Promise<ScopeBase> {
  return scopeBase(scope, root);
}

async function handshake(ari: string, root: string, timeoutMs: number): Promise<InstallCheck> {
  const name = "ari mcp serve";
  const child = Bun.spawn([ari, "mcp", "serve"], {
    cwd: root,
    detached: true,
    env: { ...process.env, ...DETACHED_GIT_ENVIRONMENT },
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const stop = (): void => signalGroup(child.pid, "SIGKILL");
  const release = onInterrupt(stop);
  const timer = setTimeout(stop, timeoutMs);
  try {
    child.stdin.write(handshakeMessages());
    await child.stdin.flush();
    const reply = await listReply(child.stdout);
    await child.stdin.end();
    return verdict(name, reply, timeoutMs, await new Response(child.stderr).text());
  } catch (error) {
    return failed(
      name,
      `'ari mcp serve' failed: ${error instanceof Error ? error.message : String(error)}`,
      INSTALL_HINT,
    );
  } finally {
    clearTimeout(timer);
    stop();
    release();
  }
}

function handshakeMessages(): string {
  const messages = [
    {
      id: 1,
      jsonrpc: "2.0",
      method: "initialize",
      params: {
        capabilities: {},
        clientInfo: { name: "ari-install", version: "1" },
        protocolVersion: PROTOCOL_VERSION,
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { id: LIST_ID, jsonrpc: "2.0", method: "tools/list" },
  ];
  return messages.map((message) => `${JSON.stringify(message)}\n`).join("");
}

async function listReply(stdout: ReadableStream<Uint8Array>): Promise<JsonObject | null> {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of stdout) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const message = parseLine(line);
      if (message !== null && message.id === LIST_ID) return message;
    }
  }
  return null;
}

function parseLine(line: string): JsonObject | null {
  try {
    const value: unknown = JSON.parse(line);
    return isJsonObject(value) ? value : null;
  } catch {
    return null;
  }
}

function verdict(name: string, reply: JsonObject | null, timeoutMs: number, stderr: string): InstallCheck {
  if (reply === null) {
    const cause = stderr.trim().split("\n").at(-1) ?? "";
    const detail = cause.length > 0 ? `stopped without answering: ${cause}` : `did not answer within ${timeoutMs} ms`;
    return failed(name, detail, "Run 'ari mcp serve' in this repository to see why");
  }
  const tools = toolNames(reply);
  if (!tools.includes(EXPECTED_TOOL)) {
    return failed(name, "answered tools/list without ari's tools", "Make sure 'ari' on PATH is @r5n/ariadne");
  }
  return passed(name, `answers, with ${tools.length} tools`);
}

function toolNames(reply: JsonObject): string[] {
  const result = reply.result;
  if (!isJsonObject(result) || !Array.isArray(result.tools)) return [];
  return result.tools.flatMap((tool: unknown) =>
    isJsonObject(tool) && typeof tool.name === "string" ? [tool.name] : [],
  );
}

function passed(name: string, detail: string): InstallCheck {
  return { detail, hint: null, name, ok: true };
}

function failed(name: string, detail: string, hint: string): InstallCheck {
  return { detail, hint, name, ok: false };
}

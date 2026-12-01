import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { INSTALL_SCOPES, requireScope, scopeBase } from "../services/integrations/scope";
import {
  installMcp,
  MCP_TARGETS,
  type McpAgentSummary,
  type McpChange,
  mcpSummaries,
  mcpTarget,
  uninstallMcp,
} from "../services/mcp/install";
import { serveStdio } from "../services/mcp/server";
import { requireText } from "./shared";

const TERMINAL_NOTICE =
  "ari mcp serve speaks the Model Context Protocol on stdin and stdout; an agent starts it. Press Ctrl-D to stop.\n";
const AGENT_NAMES = MCP_TARGETS.map((target) => target.agent).join(", ");

const serve = defineCommand({
  description: "Serve the task loop to an agent as a stdio MCP server",
  examples: ["ari mcp serve"],
  name: "serve",
  run: async () => {
    if (process.stdin.isTTY) process.stderr.write(TERMINAL_NOTICE);
    await serveStdio({
      cwd: process.cwd(),
      input: Bun.stdin.stream(),
      write: (line) => {
        process.stdout.write(line);
      },
    });
  },
});

function changeCommand(name: string, description: string, change: typeof installMcp) {
  const usage = `ari mcp ${name} --agent`;
  return defineCommand({
    args: args({
      agent: { description: `Agent: ${AGENT_NAMES}`, type: "string" },
      scope: { description: `Where to write: ${INSTALL_SCOPES.join(" or ")} (default: project)`, type: "string" },
    }),
    description,
    examples: [`${usage} claude`, `${usage} codex --scope user`],
    json: true,
    name,
    run: async (ctx) => {
      const target = mcpTarget(requireText(ctx.args.agent, "--agent", `${usage} <name>`));
      const scope = await scopeBase(requireScope(ctx.args.scope), process.cwd());
      ctx.output.result(change(target, scope), renderChange);
    },
  });
}

const list = defineCommand({
  description: "List the agents ari can register its MCP server with, and where it is registered",
  examples: ["ari mcp list --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const cwd = process.cwd();
    const agents = mcpSummaries(await scopeBase("project", cwd), await scopeBase("user", cwd));
    ctx.output.result({ agents }, ({ agents: rows }) => rows.map(renderSummary).join("\n"));
  },
});

export const mcp = defineCommand({
  description: "Serve ari's task tools to agents over MCP, and register the server with them",
  name: "mcp",
  subcommands: [
    serve,
    changeCommand("install", "Register 'ari mcp serve' in an agent's MCP configuration", installMcp),
    changeCommand("uninstall", "Remove ari's MCP server from an agent's configuration, and nothing else", uninstallMcp),
    list,
  ],
});

function renderChange(change: McpChange): string {
  return `${change.agent} MCP server "${change.server}" ${change.action} in ${change.file} (${change.scope} scope)`;
}

function renderSummary(summary: McpAgentSummary): string {
  const files = summary.files.map(
    (file) => `${file.scope} ${file.installed ? "installed" : "not installed"} ${file.file}`,
  );
  return `${summary.agent}  ${files.join("; ")}`;
}

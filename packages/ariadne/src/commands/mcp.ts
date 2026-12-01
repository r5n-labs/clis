import { defineCommand } from "../define-command";
import { installMcp, MCP_TARGETS, mcpSummaries, mcpTarget, uninstallMcp } from "../services/mcp/install";
import { serveStdio } from "../services/mcp/server";
import { integrationCommands } from "./integrations";

const TERMINAL_NOTICE =
  "ari mcp serve speaks the Model Context Protocol on stdin and stdout; an agent starts it. Press Ctrl-D to stop.\n";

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

const changes = integrationCommands(
  {
    agents: MCP_TARGETS.map((target) => target.agent),
    example: { project: "claude", user: "codex" },
    group: "mcp",
    install: installMcp,
    noun: 'MCP server "ari"',
    summaries: mcpSummaries,
    target: mcpTarget,
    uninstall: uninstallMcp,
  },
  {
    install: "Register 'ari mcp serve' in an agent's MCP configuration",
    list: "List the agents ari can register its MCP server with, and where it is registered",
    uninstall: "Remove ari's MCP server from an agent's configuration, and nothing else",
  },
);

export const mcp = defineCommand({
  description: "Serve ari's task tools to agents over MCP, and register the server with them",
  name: "mcp",
  subcommands: [serve, ...changes],
});

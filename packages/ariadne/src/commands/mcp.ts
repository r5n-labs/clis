import { defineCommand } from "../define-command";
import { serveStdio } from "../services/mcp/server";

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

export const mcp = defineCommand({
  description: "Serve ari's task tools to agents over MCP",
  name: "mcp",
  subcommands: [serve],
});

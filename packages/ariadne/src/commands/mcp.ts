import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { INSTALL_SCOPES, requireScope, type ScopeBase, scopeBase } from "../services/integrations/scope";
import {
  installMcp,
  MCP_TARGETS,
  type McpAgentSummary,
  type McpChange,
  type McpTarget,
  mcpSummaries,
  mcpTarget,
  uninstallMcp,
} from "../services/mcp/install";
import { serveStdio } from "../services/mcp/server";
import { requireText } from "./shared";

type Verb = "install" | "uninstall";

const TERMINAL_NOTICE =
  "ari mcp serve speaks the Model Context Protocol on stdin and stdout; an agent starts it. Press Ctrl-D to stop.\n";
const DESCRIPTIONS: Readonly<Record<Verb, string>> = {
  install: "Register 'ari mcp serve' in an agent's MCP configuration",
  uninstall: "Remove ari's MCP server from an agent's configuration, and nothing else",
};
const APPLY: Readonly<Record<Verb, (target: McpTarget, scope: ScopeBase) => McpChange>> = {
  install: installMcp,
  uninstall: uninstallMcp,
};

const mcpArgs = args({
  agent: { description: `Agent: ${MCP_TARGETS.map((target) => target.agent).join(", ")}`, type: "string" },
  scope: { description: `Where to write: ${INSTALL_SCOPES.join(" or ")} (default: project)`, type: "string" },
});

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

function change(verb: Verb) {
  const usage = `ari mcp ${verb} --agent`;
  return defineCommand({
    args: mcpArgs,
    description: DESCRIPTIONS[verb],
    examples: [`${usage} claude`, `${usage} codex --scope user`],
    json: true,
    name: verb,
    run: async (ctx) => {
      const target = mcpTarget(requireText(ctx.args.agent, "--agent", `${usage} <name>`));
      const scope = await scopeBase(requireScope(ctx.args.scope), process.cwd());
      ctx.output.result(
        APPLY[verb](target, scope),
        (done) => `${done.agent} MCP server "ari" ${done.action} in ${done.file} (${done.scope} scope)`,
      );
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
    const rows = mcpSummaries(await scopeBase("project", cwd), await scopeBase("user", cwd));
    ctx.output.result({ agents: rows }, ({ agents }) => agents.map(renderSummary).join("\n"));
  },
});

export const mcp = defineCommand({
  description: "Serve ari's task tools to agents over MCP, and register the server with them",
  name: "mcp",
  subcommands: [serve, change("install"), change("uninstall"), list],
});

function renderSummary(summary: McpAgentSummary): string {
  const files = summary.files.map(
    (file) => `${file.scope} ${file.installed ? "installed" : "not installed"} ${file.file}`,
  );
  return `${summary.agent}  ${files.join("; ")}`;
}

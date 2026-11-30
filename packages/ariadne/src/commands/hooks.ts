import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import {
  type AgentSummary,
  hookAgentNames,
  installHooks,
  listHookAgents,
  respondToHook,
} from "../services/hooks/registry";
import { projectRoot, requireText } from "./shared";

const hooksInstall = defineCommand({
  args: args({ agent: { description: `Agent: ${hookAgentNames().join(", ")}`, type: "string" } }),
  description: "Install ari hooks into an agent's project settings or into git",
  examples: ["ari hooks install --agent claude", "ari hooks install --agent git"],
  json: true,
  name: "install",
  run: async (ctx) => {
    const agent = requireText(ctx.args.agent, "--agent", "ari hooks install --agent <name>");
    const installed = await installHooks(await projectRoot(), agent);
    ctx.output.result(installed, (result) =>
      "files" in result
        ? result.files.map((file) => `git ${file.hook}: ${file.action} (${file.path})`).join("\n")
        : `${result.agent} hooks ${result.action} in ${result.file}: ${result.events.join(", ")}`,
    );
  },
});

const hooksList = defineCommand({
  description: "List the agents ari has hook adapters for and whether they are installed here",
  examples: ["ari hooks list --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const agents = await listHookAgents(await projectRoot());
    ctx.output.result({ agents }, ({ agents: rows }) => rows.map(renderAgent).join("\n"));
  },
});

export const hooks = defineCommand({
  description: "Install and list agent and git hook integrations",
  name: "hooks",
  subcommands: [hooksInstall, hooksList],
});

export const hook = defineCommand({
  description: "Answer an agent hook: reads the agent's JSON payload on stdin and prints its decision",
  examples: ["ari hook claude before-edit < payload.json"],
  name: "hook",
  positionals: positionals({
    agent: { description: "Agent name", required: true },
    event: { description: "before-edit, before-shell, after-tool, stop, pre-compact or session-start", required: true },
  }),
  run: async (ctx) => {
    const stdin = process.stdin.isTTY ? "" : await Bun.stdin.text();
    const response = await respondToHook(ctx.positionals.agent, ctx.positionals.event, stdin, process.cwd());
    if (response.warning !== null) process.stderr.write(`${response.warning}\n`);
    if (response.stdout.length > 0) process.stdout.write(`${response.stdout}\n`);
  },
});

function renderAgent(agent: AgentSummary): string {
  const state = agent.installed ? "installed" : "not installed";
  return `${agent.agent}  ${agent.support}  ${state}  ${agent.file}  ${agent.events.join(", ")}`;
}

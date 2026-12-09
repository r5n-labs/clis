import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { InstalledGitHooks } from "../services/hooks/git";
import type { InstalledHooks, UninstalledHooks } from "../services/hooks/install";
import {
  type AgentSummary,
  hookAgentNames,
  installHooks,
  listHookAgents,
  respondToHook,
  uninstallHooks,
} from "../services/hooks/registry";
import { projectRoot, requireText } from "./shared";

type HooksChange = InstalledHooks | UninstalledHooks | InstalledGitHooks;

function hooksCommand(
  name: string,
  description: string,
  change: (root: string, agent: string) => Promise<HooksChange>,
) {
  const command = `ari hooks ${name} --agent`;
  return defineCommand({
    args: args({ agent: { description: `Agent: ${hookAgentNames().join(", ")}`, type: "string" } }),
    description,
    examples: [`${command} claude`, `${command} git`],
    json: true,
    name,
    run: async (ctx) => {
      const agent = requireText(ctx.args.agent, "--agent", `${command} <name>`);
      ctx.output.result(await change(await projectRoot(), agent), renderChange);
    },
  });
}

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
  description: "Install, uninstall and list agent and git hook integrations",
  name: "hooks",
  subcommands: [
    hooksCommand(
      "install",
      "Install ari hooks into an agent's project settings or into git; for Claude Code also switch auto memory off",
      installHooks,
    ),
    hooksCommand(
      "uninstall",
      "Remove ari hooks from an agent's project settings or from git, and the auto memory setting ari added",
      uninstallHooks,
    ),
    hooksList,
  ],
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
    if (response.expired) await stopPendingChecks();
  },
});

async function stopPendingChecks(): Promise<never> {
  await new Promise<void>((resolve) => process.stdout.write("", () => resolve()));
  return process.exit();
}

function renderChange(result: HooksChange): string {
  if ("files" in result) {
    return result.files.map((file) => `git ${file.hook}: ${file.action} (${file.path})`).join("\n");
  }
  const events = "events" in result ? `: ${result.events.join(", ")}` : "";
  const settings =
    "settings" in result ? result.settings.map((change) => `${result.agent} ${change.key}: ${change.action}`) : [];
  return [`${result.agent} hooks ${result.action} in ${result.file}${events}`, ...settings].join("\n");
}

function renderAgent(agent: AgentSummary): string {
  const state = agent.installed ? "installed" : "not installed";
  return `${agent.agent}  ${agent.support}  ${state}  ${agent.file}  ${agent.events.join(", ")}`;
}

import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type DetectedAgent, detectAgents } from "../services/agents/detect";
import {
  type AgentChange,
  type AgentListing,
  addAgent,
  describeRef,
  listAgents,
  removeAgent,
} from "../services/agents/manage";
import { AGENT_PRESETS, PRESET_ROLES, requirePresetRole } from "../services/agents/presets";
import { carryTrust } from "../services/trust/carry";
import { optionalText, projectRoot } from "./shared";

const PRESET_NAMES = AGENT_PRESETS.map((preset) => preset.name).join(", ");

const list = defineCommand({
  description: "List the configured agents, their roles and the routing; environment values are never shown",
  examples: ["ari agents list --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    ctx.output.result(listAgents(await projectRoot()), renderListing);
  },
});

const add = defineCommand({
  args: args({
    model: { description: "Model the agent uses unless the routing or --model says otherwise", type: "string" },
    name: { description: "Name in config.agents (default: the preset's name)", type: "string" },
    role: { description: `What the agent does: ${PRESET_ROLES.join(", ")} (default: task)`, type: "string" },
  }),
  description: "Add an agent from a preset with least-privilege, non-interactive flags to .ari/config.json",
  examples: [
    "ari agents add claude",
    "ari agents add codex --name codex-review --role review --model gpt-5.5",
    "ari agents add gemini --role both",
  ],
  json: true,
  name: "add",
  positionals: positionals({ preset: { description: `Preset: ${PRESET_NAMES}`, required: true } }),
  run: async (ctx) => {
    const root = await projectRoot();
    const change = await carryTrust(root, () =>
      addAgent(root, {
        model: optionalText(ctx.args.model, "--model"),
        name: optionalText(ctx.args.name, "--name"),
        preset: ctx.positionals.preset,
        role: requirePresetRole(ctx.args.role),
      }),
    );
    ctx.output.result(change, renderChange);
  },
});

const remove = defineCommand({
  description: "Remove an agent from .ari/config.json unless the routing or the review gate still names it",
  examples: ["ari agents remove codex-review"],
  json: true,
  name: "remove",
  positionals: positionals({ name: { description: "Agent name in config.agents", required: true } }),
  run: async (ctx) => {
    const root = await projectRoot();
    ctx.output.result(await carryTrust(root, () => removeAgent(root, ctx.positionals.name)), renderChange);
  },
});

const detect = defineCommand({
  description: "Find the preset agents' binaries on PATH and their versions, running only '<binary> --version'",
  examples: ["ari agents detect --json"],
  json: true,
  name: "detect",
  run: async (ctx) => {
    ctx.output.result({ agents: await detectAgents() }, ({ agents }) => agents.map(renderDetected).join("\n"));
  },
});

export const agents = defineCommand({
  description: "Configure the agents that 'ari run' and 'ari review' start",
  name: "agents",
  subcommands: [list, add, remove, detect],
});

function renderListing(listing: AgentListing): string {
  const rows = listing.agents.map((agent) => {
    const model = agent.model === null ? "" : `, model ${agent.model}`;
    const environment = agent.inheritEnv ? ", inherits the whole environment" : "";
    return `${agent.name}  ${agent.roles.join("+")}${model}${environment}: ${agent.command.join(" ")}`;
  });
  const { default: fallback, review, stages } = listing.routing;
  const routes = Object.entries(stages).map(([stage, ref]) => `  stage ${stage}: ${describeRef(ref)}`);
  const routing = [`routing default: ${describeRef(fallback)}`, ...routes, `routing review: ${describeRef(review)}`];
  return [...(rows.length === 0 ? ["No agents are configured; run 'ari agents add <preset>'"] : rows), ...routing].join(
    "\n",
  );
}

function renderChange(change: AgentChange): string {
  return `Agent "${change.name}" ${change.action} in .ari/config.json`;
}

function renderDetected(agent: DetectedAgent): string {
  if (agent.path === null) return `${agent.preset}  not found on PATH`;
  return `${agent.preset}  ${agent.path}  ${agent.version ?? "version unknown"}`;
}

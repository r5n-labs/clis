import { isDeepStrictEqual } from "node:util";
import { Exit } from "@r5n/cli-core";
import { agentRoles } from "../../domain/agents-config";
import { configProblem } from "../../domain/config";
import type { AgentRef, AgentRole, AriConfig } from "../../domain/types";
import {
  type InstallAction,
  isJsonObject,
  type JsonObject,
  readJsonObject,
  writeJsonObject,
} from "../hooks/settings-file";
import { CONFIG_PATH, readConfig } from "../store";
import { type PresetRole, presetEntry, requirePreset } from "./presets";

export type AddAgentOptions = { preset: string; name?: string; model?: string; role: PresetRole };
export type AgentChange = { name: string; action: InstallAction; preset?: string; entry?: JsonObject };
export type AgentSummary = {
  name: string;
  roles: readonly AgentRole[];
  command: string[];
  reviewCommand: string[] | null;
  model: string | null;
  modelFlag: string | null;
  env: string[];
  inheritEnv: boolean;
  timeoutSeconds: number | null;
};
export type AgentListing = { agents: AgentSummary[]; routing: AriConfig["routing"] };

const AGENTS_KEY = "agents";
const FAILURE_EXIT_CODE = 1;

export function addAgent(root: string, options: AddAgentOptions): AgentChange {
  const preset = requirePreset(options.preset);
  const name = options.name ?? preset.name;
  const entry: JsonObject = presetEntry(preset, options.role, options.model);
  const { agents, settings } = configObject(root);
  const existing = agents[name];
  if (existing !== undefined && isDeepStrictEqual(existing, entry)) {
    return { action: "unchanged", entry, name, preset: preset.name };
  }
  if (existing !== undefined) {
    throw new Exit(
      `agents.${name} already exists with other settings`,
      `Choose another name with --name, or run 'ari agents remove ${name}' first`,
      FAILURE_EXIT_CODE,
      { tag: "AgentExists" },
    );
  }
  const next = { ...settings, [AGENTS_KEY]: { ...agents, [name]: entry } };
  requireValid(next, `ari cannot add agent "${name}"`, "Choose another name with --name");
  return { action: writeJsonObject(root, CONFIG_PATH, next), entry, name, preset: preset.name };
}

export function removeAgent(root: string, name: string): AgentChange {
  const { agents, settings } = configObject(root);
  if (agents[name] === undefined) return { action: "unchanged", name };
  const { [name]: _, ...others } = agents;
  const next = { ...settings, [AGENTS_KEY]: others };
  requireValid(
    next,
    `ari cannot remove agent "${name}"`,
    `Change the routing and review settings that name "${name}" in ${CONFIG_PATH} first`,
  );
  writeJsonObject(root, CONFIG_PATH, next);
  return { action: "removed", name };
}

export function listAgents(root: string): AgentListing {
  const config = readConfig(root);
  const agents = Object.entries(config.agents)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, agent]) => ({
      command: agent.command,
      env: agent.env ?? [],
      inheritEnv: agent.inheritEnv === true,
      model: agent.model ?? null,
      modelFlag: agent.modelFlag ?? null,
      name,
      reviewCommand: agent.reviewCommand ?? null,
      roles: agentRoles(agent),
      timeoutSeconds: agent.timeoutSeconds ?? null,
    }));
  return { agents, routing: config.routing };
}

export function describeRef(ref: AgentRef | null): string {
  if (ref === null) return "none";
  return ref.model === null ? ref.agent : `${ref.agent} (${ref.model})`;
}

function configObject(root: string): { settings: JsonObject; agents: JsonObject } {
  readConfig(root);
  const settings = readJsonObject(root, CONFIG_PATH) ?? {};
  const agents = settings[AGENTS_KEY] ?? {};
  return { agents: isJsonObject(agents) ? agents : {}, settings };
}

function requireValid(next: JsonObject, message: string, hint: string): void {
  const problem = configProblem(next);
  if (problem !== null) throw new Exit(`${message}: ${problem}`, hint, FAILURE_EXIT_CODE, { tag: "InvalidConfig" });
}

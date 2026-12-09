import { Exit, errorMessage, UsageError } from "@r5n/cli-core";
import { stateDirectory } from "../store";
import { HOOK_ADAPTERS, renderDecision } from "./adapters";
import { GIT_HOOK_NAMES, gitHooksInstalled, type InstalledGitHooks, installGitHooks, uninstallGitHooks } from "./git";
import {
  agentHooksInstalled,
  type InstalledHooks,
  implementedEvents,
  installAgentHooks,
  type UninstalledHooks,
  uninstallAgentHooks,
} from "./install";
import { evaluateHook } from "./policy";
import { isJsonObject } from "./settings-file";
import {
  type AgentSupport,
  HOOK_EVENTS,
  type HookAdapter,
  type HookEvent,
  type HookPayload,
  isHookEvent,
  PERMISSION_EVENTS,
} from "./types";

export type HookResponse = { stdout: string; expired: boolean; warning: string | null };
export type AgentSummary = {
  agent: string;
  label: string;
  support: AgentSupport | "git";
  file: string;
  events: string[];
  installed: boolean;
};

const GIT_AGENT = "git";
const PLUGIN_ONLY_AGENTS: Readonly<Record<string, string>> = { amp: "Amp", opencode: "OpenCode" };
const GIT_HOOKS_DIRECTORY = ".git/hooks";

export function hookAgentNames(): string[] {
  return [...HOOK_ADAPTERS.map((adapter) => adapter.name), GIT_AGENT];
}

export function hookAdapter(name: string): HookAdapter {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === name);
  if (adapter !== undefined) return adapter;
  if (name === GIT_AGENT) {
    throw new UsageError(
      "git hooks run 'ari scope --staged' and 'ari verify' directly",
      "Run 'ari hooks install --agent git'",
    );
  }
  const pluginOnly = PLUGIN_ONLY_AGENTS[name];
  if (pluginOnly !== undefined) {
    throw new Exit(
      `${pluginOnly} hooks run only as in-process plugins, which ari does not ship`,
      "Rely on the AGENTS.md block from 'ari init', 'ari hooks install --agent git' and 'ari verify' in CI",
    );
  }
  throw new UsageError(`Unknown agent "${name}"`, `Choose one of: ${hookAgentNames().join(", ")}`);
}

export function requireHookAgent(name: string): void {
  if (name !== GIT_AGENT) hookAdapter(name);
}

export async function installHooks(root: string, agent: string): Promise<InstalledHooks | InstalledGitHooks> {
  if (agent === GIT_AGENT) return installGitHooks(root);
  return installAgentHooks(root, hookAdapter(agent), await stateDirectory(root));
}

export async function uninstallHooks(root: string, agent: string): Promise<UninstalledHooks | InstalledGitHooks> {
  if (agent === GIT_AGENT) return uninstallGitHooks(root);
  return uninstallAgentHooks(root, hookAdapter(agent), await stateDirectory(root));
}

export async function listHookAgents(root: string): Promise<AgentSummary[]> {
  const agents = HOOK_ADAPTERS.map((adapter) => ({
    agent: adapter.name,
    events: implementedEvents(adapter),
    file: adapter.file,
    installed: agentHooksInstalled(root, adapter),
    label: adapter.label,
    support: adapter.support,
  }));
  return [
    ...agents,
    {
      agent: GIT_AGENT,
      events: [...GIT_HOOK_NAMES],
      file: GIT_HOOKS_DIRECTORY,
      installed: await gitHooksInstalled(root),
      label: "git",
      support: "git",
    },
  ];
}

export async function respondToHook(agent: string, event: string, stdin: string, cwd: string): Promise<HookResponse> {
  const adapter = hookAdapter(agent);
  const hookEvent = requireEvent(adapter, event);
  try {
    const { decision, expired, warning } = await evaluateHook(
      adapter.parse(hookEvent, parsePayload(stdin), cwd),
      adapter,
    );
    return { expired, stdout: renderDecision(adapter, hookEvent, decision), warning };
  } catch (error) {
    if (!PERMISSION_EVENTS.has(hookEvent)) throw error;
    const reason = `ari could not check this ${hookEvent} event: ${errorMessage(error)}`;
    return { expired: false, stdout: renderDecision(adapter, hookEvent, { kind: "deny", reason }), warning: reason };
  }
}

function requireEvent(adapter: HookAdapter, event: string): HookEvent {
  if (!isHookEvent(event)) {
    throw new UsageError(`Unknown hook event "${event}"`, `Choose one of: ${HOOK_EVENTS.join(", ")}`);
  }
  if (implementedEvents(adapter).includes(event)) return event;
  throw new UsageError(
    `${adapter.label} has no ari adapter for "${event}"`,
    `Its adapter handles: ${implementedEvents(adapter).join(", ")}`,
  );
}

function parsePayload(stdin: string): HookPayload {
  if (stdin.trim().length === 0) return {};
  let value: unknown = null;
  try {
    value = JSON.parse(stdin);
  } catch {}
  if (isJsonObject(value)) return value;
  throw new Exit("The hook payload on stdin is not a JSON object", "Agents call 'ari hook' with a JSON object");
}

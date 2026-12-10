import { Exit, errorCode } from "@r5n/cli-core";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { gitHooksInstalled } from "../hooks/git";
import { agentHooksInstalled, implementedEvents } from "../hooks/install";
import type { HookAdapter } from "../hooks/types";
import type { AgentInfo, InstallState } from "./types";

export type AgentHooksReport = { file: string; events: string[]; installed: boolean };
export type AgentReport = {
  agent: string;
  label: string;
  preset: boolean;
  binary: string | null;
  path: string | null;
  version: string | null;
  support: AgentInfo["support"];
  hooks: AgentHooksReport;
};
export type GitHooksReport = { directory: string; manager: string | null; installed: boolean };
export type IntegrationReport = { agents: AgentReport[]; gitHooks: GitHooksReport };

export async function integrationReport(state: InstallState): Promise<IntegrationReport> {
  const agents = state.agents.map((info) => agentReport(state.root, info));
  const installed = state.hookManager === null ? await gitHooksInstalled(state.root) : state.hookManager.runsAri;
  return {
    agents,
    gitHooks: { directory: state.gitHooksDirectory, installed, manager: state.hookManager?.name ?? null },
  };
}

function agentReport(root: string, info: AgentInfo): AgentReport {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === info.agent);
  if (adapter === undefined) throw new Error(`ari has no hook adapter for ${info.agent}`);
  return {
    agent: info.agent,
    binary: info.binary,
    hooks: hooksReport(root, adapter),
    label: info.label,
    path: info.path,
    preset: info.preset,
    support: info.support,
    version: info.version,
  };
}

function hooksReport(root: string, adapter: HookAdapter): AgentHooksReport {
  return { events: implementedEvents(adapter), file: adapter.file, installed: installedHooks(root, adapter) };
}

function installedHooks(root: string, adapter: HookAdapter): boolean {
  try {
    return agentHooksInstalled(root, adapter);
  } catch (error) {
    if (error instanceof Exit || errorCode(error) !== undefined) return false;
    throw error;
  }
}

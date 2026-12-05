import { UsageError } from "@r5n/cli-core";
import type { RoutingChoice } from "../agents/routing-setup";
import { type InstallScope, requireScope } from "../integrations/scope";
import {
  AGENT_KINDS,
  candidateTargets,
  GIT_TARGET,
  INSTALL_AGENT_NAMES,
  isInstallAgent,
  relevantAgents,
  targetId,
} from "./planner";
import type { AgentKind, InstallAgent, InstallAnswers, InstallState } from "./types";

export type InstallFlags = {
  agent?: string;
  hooks?: boolean;
  mcp?: boolean;
  skills?: boolean;
  gitHooks?: boolean;
  scope?: string;
  init?: boolean;
  pack?: string;
  taskAgent?: string;
  reviewAgent?: string;
  taskModel?: string;
  reviewModel?: string;
};

export type TargetKindFlag = AgentKind | "git";

export type FlagAnswers = {
  init: boolean | undefined;
  pack: string | undefined;
  agents: InstallAgent[] | undefined;
  kinds: ReadonlySet<TargetKindFlag> | undefined;
  scope: InstallScope | undefined;
  routing: RoutingChoice | undefined;
};

const KIND_FLAGS = "--hooks, --mcp, --skills or --git-hooks";

export function kindFlags(
  flags: Pick<InstallFlags, "hooks" | "mcp" | "skills" | "gitHooks">,
): Set<TargetKindFlag> | undefined {
  const kinds = new Set<TargetKindFlag>([
    ...(flags.hooks === true ? (["hooks"] as const) : []),
    ...(flags.mcp === true ? (["mcp"] as const) : []),
    ...(flags.skills === true ? (["skill"] as const) : []),
    ...(flags.gitHooks === true ? (["git"] as const) : []),
  ]);
  return kinds.size === 0 ? undefined : kinds;
}

export function flagAnswers(flags: InstallFlags): FlagAnswers {
  return {
    agents: flags.agent === undefined ? undefined : parseAgents(flags.agent, "install"),
    init: flags.init,
    kinds: kindFlags(flags),
    pack: text(flags.pack, "--pack"),
    routing: routingFlags(flags),
    scope: flags.scope === undefined ? undefined : requireScope(flags.scope),
  };
}

export function hasChoices(fixed: FlagAnswers): boolean {
  return Object.values(fixed).some((value) => value !== undefined);
}

export function explicitTargets(agents: readonly InstallAgent[], kinds: ReadonlySet<TargetKindFlag>): string[] {
  const perAgent = AGENT_KINDS.filter((kind) => kinds.has(kind)).flatMap((kind) =>
    agents.map((agent) => targetId(kind, agent)),
  );
  return [...perAgent, ...(kinds.has("git") ? [GIT_TARGET] : [])];
}

export function unattendedAnswers(state: InstallState, fixed: FlagAnswers, yes: boolean): InstallAnswers {
  const missing: string[] = [];
  const init = fixed.init === true || fixed.pack !== undefined;
  if (!state.initialised && !init) missing.push("--init");
  const onlyGit = fixed.kinds !== undefined && [...fixed.kinds].every((kind) => kind === "git");
  const chosen = fixed.agents ?? (onlyGit || !yes ? [] : relevantAgents(state));
  const noneFound = yes && fixed.agents === undefined && !onlyGit && chosen.length === 0;
  if (fixed.agents === undefined && !onlyGit && (!yes || noneFound)) missing.push("--agent");
  if (fixed.kinds === undefined && !yes) missing.push(KIND_FLAGS);
  if (missing.length > 0) throw missingFlags(missing, noneFound);
  const scope = fixed.scope ?? "project";
  const recommended = fixed.kinds === undefined;
  return {
    agents: chosen,
    init,
    pack: fixed.pack ?? null,
    recommended,
    routing: fixed.routing ?? null,
    scope,
    targets: recommended
      ? candidateTargets(state, chosen, scope, init)
      : explicitTargets(chosen, fixed.kinds ?? new Set()),
  };
}

function missingFlags(missing: readonly string[], noneFound: boolean): UsageError {
  const names = missing.join(" and ");
  const found = noneFound ? "; no agent was found on PATH" : "";
  return new UsageError(
    `ari install needs ${names} when it cannot ask${found}`,
    `For example: ari install ${missing.includes("--init") ? "--init " : ""}--agent claude,codex --yes. --yes installs every supported target; see 'ari install --help'`,
  );
}

export function parseAgents(value: string, command: "install" | "uninstall"): InstallAgent[] {
  const names = [
    ...new Set(
      value
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0),
    ),
  ];
  if (names.length === 0) {
    throw new UsageError("--agent needs at least one agent", `Choose from: ${INSTALL_AGENT_NAMES.join(", ")}`);
  }
  return names.map((name) => {
    if (isInstallAgent(name)) return name;
    throw new UsageError(`ari ${command} has no agent "${name}"`, `Choose from: ${INSTALL_AGENT_NAMES.join(", ")}`);
  });
}

function routingFlags(flags: InstallFlags): RoutingChoice | undefined {
  const task = text(flags.taskAgent, "--task-agent");
  const review = text(flags.reviewAgent, "--review-agent");
  const taskModel = text(flags.taskModel, "--task-model");
  const reviewModel = text(flags.reviewModel, "--review-model");
  if (task === undefined && review === undefined) {
    const stray = taskModel !== undefined ? "--task-model" : reviewModel !== undefined ? "--review-model" : null;
    if (stray === null) return undefined;
    throw new UsageError(`${stray} needs --task-agent and --review-agent`, "Pass both agents to set the routing");
  }
  if (task === undefined || review === undefined) {
    const absent = task === undefined ? "--task-agent" : "--review-agent";
    throw new UsageError(`Routing needs ${absent} as well`, "Pass --task-agent and --review-agent together");
  }
  return { review: { agent: review, model: reviewModel ?? null }, task: { agent: task, model: taskModel ?? null } };
}

function text(value: string | undefined, flag: string): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length > 0) return trimmed;
  throw new UsageError(`${flag} must not be empty`, `Leave ${flag} out, or give it a value`);
}

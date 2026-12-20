import { UsageError } from "@r5n/cli-core";
import { isModelName, MODEL_NAME_HINT, modelNameProblem } from "../../domain/model-name";
import type { RoutingChoice } from "../agents/routing-setup";
import {
  AGENT_KINDS,
  AGENTS_MD_TARGET,
  candidateTargets,
  GIT_TARGET,
  INSTALL_AGENT_NAMES,
  isInstallAgent,
  relevantAgents,
  targetId,
} from "./planner";
import { parseSetupCommand } from "./setup";
import type { AgentKind, InstallAgent, InstallAnswers, InstallState } from "./types";

export type InstallFlags = {
  agent?: string;
  hooks?: boolean;
  gitHooks?: boolean;
  pack?: string;
  taskAgent?: string;
  reviewAgent?: string;
  taskModel?: string;
  reviewModel?: string;
  runSetup?: string;
  signing?: boolean;
};

export type TargetKindFlag = AgentKind | "git";

export type FlagAnswers = {
  pack: string | undefined;
  agents: InstallAgent[] | undefined;
  kinds: ReadonlySet<TargetKindFlag> | undefined;
  routing: RoutingChoice | undefined;
  runSetup: readonly string[] | undefined;
  signing: boolean | undefined;
};

const KIND_FLAGS = "--hooks or --git-hooks";

export function kindFlags(flags: Pick<InstallFlags, "hooks" | "gitHooks">): Set<TargetKindFlag> | undefined {
  const kinds = new Set<TargetKindFlag>([
    ...(flags.hooks === true ? (["hooks"] as const) : []),
    ...(flags.gitHooks === true ? (["git"] as const) : []),
  ]);
  return kinds.size === 0 ? undefined : kinds;
}

export function flagAnswers(flags: InstallFlags): FlagAnswers {
  return {
    agents: flags.agent === undefined ? undefined : parseAgents(flags.agent, "install"),
    kinds: kindFlags(flags),
    pack: text(flags.pack, "--pack"),
    routing: routingFlags(flags),
    runSetup: flags.runSetup === undefined ? undefined : parseSetupCommand(flags.runSetup),
    signing: flags.signing,
  };
}

export function hasChoices(fixed: FlagAnswers): boolean {
  const { signing, ...layers } = fixed;
  return signing === true || Object.values(layers).some((value) => value !== undefined);
}

export function signingOnly(fixed: FlagAnswers): boolean {
  return fixed.signing === true && !hasLayers(fixed);
}

export function signingOnlyAnswers(state: InstallState, fixed: FlagAnswers): InstallAnswers {
  const answers = {
    agents: [],
    init: needsSetup(state, fixed),
    pack: fixed.pack ?? null,
    recommended: false,
    routing: null,
    targets: [],
  };
  return withRunSetup(answers, fixed);
}

export function withRunSetup(answers: InstallAnswers, fixed: Pick<FlagAnswers, "runSetup">): InstallAnswers {
  return fixed.runSetup === undefined ? answers : { ...answers, runSetup: fixed.runSetup };
}

function hasLayers(fixed: FlagAnswers): boolean {
  return fixed.agents !== undefined || fixed.kinds !== undefined || fixed.routing !== undefined;
}

export function explicitTargets(agents: readonly InstallAgent[], kinds: ReadonlySet<TargetKindFlag>): string[] {
  const perAgent = AGENT_KINDS.filter((kind) => kinds.has(kind)).flatMap((kind) =>
    agents.map((agent) => targetId(kind, agent)),
  );
  return [...perAgent, ...(kinds.has("git") ? [GIT_TARGET] : [])];
}

export function needsSetup(state: InstallState, fixed: Pick<FlagAnswers, "pack">): boolean {
  const block = state.targets.some((target) => target.id === AGENTS_MD_TARGET && target.status !== "missing");
  return !state.initialised || !block || fixed.pack !== undefined;
}

export function unattendedAnswers(state: InstallState, fixed: FlagAnswers, yes: boolean): InstallAnswers {
  if (signingOnly(fixed)) return signingOnlyAnswers(state, fixed);
  const layers = hasLayers(fixed);
  if (!layers && !yes) {
    const bare = { agents: [], init: true, pack: fixed.pack ?? null, recommended: false, routing: null, targets: [] };
    return withRunSetup(bare, fixed);
  }
  const missing: string[] = [];
  const init = needsSetup(state, fixed);
  const onlyGit = fixed.kinds !== undefined && [...fixed.kinds].every((kind) => kind === "git");
  const chosen = fixed.agents ?? (onlyGit || !yes ? [] : relevantAgents(state));
  const noneFound = yes && fixed.agents === undefined && !onlyGit && chosen.length === 0;
  if (fixed.agents === undefined && !onlyGit && (!yes || noneFound)) missing.push("--agent");
  if (fixed.kinds === undefined && !yes) missing.push(KIND_FLAGS);
  if (missing.length > 0) throw missingFlags(missing, noneFound);
  const recommended = fixed.kinds === undefined;
  const answers = {
    agents: chosen,
    init,
    pack: fixed.pack ?? null,
    recommended,
    routing: fixed.routing ?? null,
    targets: recommended ? candidateTargets(state, chosen, init) : explicitTargets(chosen, fixed.kinds ?? new Set()),
  };
  return withRunSetup(answers, fixed);
}

function missingFlags(missing: readonly string[], noneFound: boolean): UsageError {
  const names = missing.join(" and ");
  const found = noneFound ? "; no agent was found on PATH" : "";
  return new UsageError(
    `ari install needs ${names} when it cannot ask${found}`,
    "For example: ari install --agent claude,codex --hooks, or --yes for every supported target; a bare 'ari install' writes only .ari/config.json and the AGENTS.md block",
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
  const taskModel = modelText(flags.taskModel, "--task-model");
  const reviewModel = modelText(flags.reviewModel, "--review-model");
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

function modelText(value: string | undefined, flag: string): string | undefined {
  const model = text(value, flag);
  if (model === undefined || isModelName(model)) return model;
  throw new UsageError(modelNameProblem(flag), MODEL_NAME_HINT);
}

import { Exit, UsageError } from "@r5n/cli-core";
import type { RoutingChoice } from "../agents/routing-setup";
import type { InstallScope } from "../integrations/scope";
import { SKILLS, skillsFor } from "../skills/registry";
import type {
  AgentInfo,
  AgentKind,
  InstallAgent,
  InstallAnswers,
  InstallPlan,
  InstallState,
  InstallWarning,
  PlannedTarget,
  Problem,
  TargetAction,
  TargetState,
  TargetStatus,
} from "./types";

export type TargetOption = {
  id: string;
  agent: InstallAgent | null;
  kind: AgentKind | "config" | "git";
  scope: InstallScope;
  file: string | null;
  status: TargetStatus | null;
  skip: string | null;
  problem: Problem | null;
  elsewhere: InstallScope | null;
};

export type RoutingCandidate = { name: string; roles: readonly string[]; model: string | null; configured: boolean };

export const INSTALL_AGENT_NAMES: readonly InstallAgent[] = ["claude", "codex", "gemini", "cursor", "copilot"];
export const AGENT_KINDS: readonly AgentKind[] = ["hooks", "mcp", "skill"];
export const KIND_LABELS: Readonly<Record<AgentKind, string>> = { hooks: "hooks", mcp: "MCP server", skill: "skill" };
export const INSTALLED_ACTIONS: ReadonlySet<TargetAction> = new Set(["created", "updated", "unchanged"]);
export const CHANGED_ACTIONS: ReadonlySet<TargetAction> = new Set(["created", "updated"]);
export const CONFIG_TARGET = "config";
export const AGENTS_MD_TARGET = "agents-md";
export const GIT_TARGET = "git";
export const CLAUDE_USER_MCP_COMMAND = "claude mcp add --scope user ari -- ari mcp serve";

const CONFIG_FILE = ".ari/config.json";
const AGENTS_FILE = "AGENTS.md";
const CLAUDE_HOOKS_FILE = ".claude/settings.json";
const HOOK_READERS: readonly InstallAgent[] = ["cursor", "copilot"];
const SKILL_READERS: Readonly<Partial<Record<InstallAgent, readonly InstallAgent[]>>> = {
  cursor: ["claude", "codex"],
  gemini: ["codex"],
};
const PRESET_NAMES = ["claude", "codex", "gemini"];
const ID_SEPARATOR = ":";

export function targetId(kind: AgentKind, agent: InstallAgent): string {
  return `${kind}${ID_SEPARATOR}${agent}`;
}

export function isInstallAgent(value: string): value is InstallAgent {
  return (INSTALL_AGENT_NAMES as readonly string[]).includes(value);
}

export function agentInfo(state: InstallState, agent: InstallAgent): AgentInfo {
  const info = state.agents.find((candidate) => candidate.agent === agent);
  if (info !== undefined) return info;
  throw new Error(`No detected state for agent ${agent}`);
}

export function relevantAgents(state: InstallState): InstallAgent[] {
  const installed = new Set(state.targets.filter(isInstalled).map((target) => target.agent));
  return INSTALL_AGENT_NAMES.filter((agent) => agentInfo(state, agent).path !== null || installed.has(agent));
}

export function targetOptions(
  state: InstallState,
  agents: readonly InstallAgent[],
  scope: InstallScope,
  initialising: boolean,
): TargetOption[] {
  const agentsMd = state.initialised && !initialising ? [fromState(state, AGENTS_MD_TARGET, "project")] : [];
  const perAgent = AGENT_KINDS.flatMap((kind) =>
    INSTALL_AGENT_NAMES.filter((agent) => agents.includes(agent)).map((agent) =>
      agentOption(state, agent, kind, scope),
    ),
  );
  return [...agentsMd, ...perAgent, gitOption(state)];
}

function recommendedTargets(
  state: InstallState,
  agents: readonly InstallAgent[],
  scope: InstallScope,
  initialising: boolean,
): string[] {
  const usable = targetOptions(state, agents, scope, initialising).filter(
    (option) => option.skip === null && option.problem === null,
  );
  const ids = usable.map((option) => option.id);
  const drops = new Set(duplicateDrops(state, ids).map(({ id }) => id));
  return ids.filter((id) => !drops.has(id));
}

export function candidateTargets(
  state: InstallState,
  agents: readonly InstallAgent[],
  scope: InstallScope,
  initialising: boolean,
): string[] {
  return targetOptions(state, agents, scope, initialising).map((option) => option.id);
}

export function preselectedTargets(
  state: InstallState,
  agents: readonly InstallAgent[],
  scope: InstallScope,
  initialising: boolean,
): string[] {
  const options = targetOptions(state, agents, scope, initialising);
  const pending = new Set(
    options.filter((option) => option.status !== "current" && option.elsewhere === null).map((option) => option.id),
  );
  return recommendedTargets(state, agents, scope, initialising).filter((id) => pending.has(id));
}

export function routingCandidates(state: InstallState, agents: readonly InstallAgent[]): RoutingCandidate[] {
  const configured = state.configured.map((agent) => ({ ...agent, configured: true }));
  const names = new Set(configured.map((agent) => agent.name));
  const presets = agents
    .filter((agent) => agentInfo(state, agent).preset && !names.has(agent))
    .map((name) => ({ configured: false, model: null, name, roles: [] }));
  return [...configured, ...presets];
}

export function planInstall(state: InstallState, answers: InstallAnswers): InstallPlan {
  if (answers.pack !== null && !state.packs.some((pack) => pack.name === answers.pack)) {
    throw new UsageError(
      `Unknown pack "${answers.pack}"`,
      `Choose one of: ${state.packs.map((pack) => pack.name).join(", ")}`,
    );
  }
  if (answers.routing !== null) checkRouting(state, answers.routing, answers.init);
  const initialising = answers.init;
  const options = targetOptions(state, answers.agents, answers.scope, initialising);
  const requested = new Set(answers.targets);
  const drops = answers.recommended ? duplicateDrops(state, answers.targets) : [];
  const dropped = new Map(drops.map(({ id, reason }) => [id, reason]));
  const config: PlannedTarget[] = initialising
    ? [
        planned(CONFIG_TARGET, null, "config", "project", CONFIG_FILE, null),
        planned(AGENTS_MD_TARGET, null, "config", "project", AGENTS_FILE, null),
      ]
    : [];
  const kinds = new Set(options.filter((option) => requested.has(option.id)).map((option) => option.kind));
  const chosen = options.flatMap((option): PlannedTarget[] => {
    const wanted = requested.has(option.id) || (option.skip !== null && kinds.has(option.kind));
    if (!wanted) return [];
    const blocked = answers.recommended && option.problem !== null ? problemText(option.problem) : null;
    const skip = option.skip ?? dropped.get(option.id) ?? blocked;
    return [planned(option.id, option.agent, option.kind, option.scope, option.file, skip)];
  });
  const routing = answers.routing === null ? [] : [planned("routing", null, "routing", "project", CONFIG_FILE, null)];
  return {
    init: initialising,
    pack: answers.pack,
    routing: answers.routing,
    scope: answers.scope,
    targets: [...config, ...chosen, ...routing],
    warnings: installWarnings(state, { ...answers, targets: answers.targets.filter((id) => !dropped.has(id)) }),
  };
}

export function installWarnings(state: InstallState, answers: InstallAnswers): InstallWarning[] {
  const options = targetOptions(state, answers.agents, answers.scope, answers.init);
  const requested = new Set(answers.targets);
  const usable = new Set(options.filter((option) => option.skip === null).map((option) => option.id));
  const installed = installedIds(state);
  const effective = new Set([...[...requested].filter((id) => usable.has(id)), ...installed]);
  const context: WarningContext = { answers, effective, installed, requested, state };
  return [
    ...missingBinaries(context),
    ...claudeUserMcp(context),
    ...managedGitHooks(context),
    ...hooksTwice(context),
    ...skillsTwice(context),
    ...blockedTargets(context, options),
  ];
}

type WarningContext = {
  state: InstallState;
  answers: InstallAnswers;
  requested: ReadonlySet<string>;
  installed: ReadonlySet<string>;
  effective: ReadonlySet<string>;
};

function missingBinaries({ answers, state }: WarningContext): InstallWarning[] {
  return answers.agents.flatMap((agent) => {
    const info = agentInfo(state, agent);
    if (info.path !== null) return [];
    return [
      warning(
        "agent-not-found",
        `${info.label} was not found on PATH (looked for ${info.binaries.join(", ")})`,
        `ari writes its files anyway; they take effect once ${info.label} is installed`,
      ),
    ];
  });
}

function claudeUserMcp({ answers, requested }: WarningContext): InstallWarning[] {
  if (answers.scope !== "user" || !requested.has(targetId("mcp", "claude"))) return [];
  return [
    warning(
      "claude-user-mcp",
      "Claude Code keeps user-scope MCP servers in its own state file, which ari does not edit",
      `Run: ${CLAUDE_USER_MCP_COMMAND}`,
    ),
  ];
}

function managedGitHooks({ requested, state }: WarningContext): InstallWarning[] {
  const manager = state.hookManager;
  if (manager === null || !requested.has(GIT_TARGET)) return [];
  return [warning("git-hooks-managed", managerMessage(manager.name), manager.hint)];
}

function hooksTwice({ effective, installed, requested, state }: WarningContext): InstallWarning[] {
  const claude = targetId("hooks", "claude");
  if (!effective.has(claude)) return [];
  return HOOK_READERS.flatMap((reader) => {
    const id = targetId("hooks", reader);
    if (!effective.has(id) || !(requested.has(id) || requested.has(claude))) return [];
    const label = agentInfo(state, reader).label;
    const drop = requested.has(id) && !installed.has(id) ? [id] : [];
    const fix =
      drop.length > 0
        ? `Leave out ${label}'s hooks; it runs Claude Code's`
        : `Run 'ari hooks uninstall --agent ${reader}', or leave out Claude Code's hooks`;
    const message = `${label} also runs Claude Code's hooks from ${CLAUDE_HOOKS_FILE}, so every ari hook would run twice there`;
    return [warning("hooks-twice", message, fix, drop)];
  });
}

function skillsTwice({ answers, effective, installed, requested, state }: WarningContext): InstallWarning[] {
  return INSTALL_AGENT_NAMES.flatMap((reader) => {
    const others = SKILL_READERS[reader];
    if (others === undefined || !answers.agents.includes(reader)) return [];
    const sources = [reader, ...others].filter((agent) => effective.has(targetId("skill", agent)));
    if (sources.length < 2 || !sources.some((agent) => requested.has(targetId("skill", agent)))) return [];
    const label = agentInfo(state, reader).label;
    const own = targetId("skill", reader);
    const drop = requested.has(own) && !installed.has(own) && sources.includes(reader) ? [own] : [];
    const directories = sources.map((agent) => skillDirectory(state, agent));
    const copies = sources.filter((agent) => agent !== reader).map((agent) => skillDirectory(state, agent));
    const gap = skillGap(state, sources);
    const needed = sources.map((agent) => agentInfo(state, agent).label).join(" and ");
    const fix =
      drop.length > 0
        ? `Leave out ${label}'s own skill; it reads the copy in ${copies.join(" and ")}`
        : sources.includes(reader)
          ? `Run 'ari skills uninstall --agent ${reader}'; ${label} reads the copy in ${copies.join(" and ")}`
          : `The copies ${gap === null ? "are identical" : `match ${gap}`}; keep both while ${needed} need them`;
    const message = `${label} reads ${directories.join(" and ")}, so it would load the ariadne skills ${times(sources.length)}${gap === null ? "" : `, ${gap}`}`;
    return [warning("skill-twice", message, fix, drop)];
  });
}

function skillGap(state: InstallState, sources: readonly InstallAgent[]): string | null {
  const gaps = SKILLS.flatMap((skill) => {
    const holders = sources.filter((agent) => skillsFor(agent).includes(skill));
    if (holders.length === 0 || holders.length === sources.length) return [];
    const where = holders.map((agent) => skillDirectory(state, agent)).join(" and ");
    return [`${skill.name}, which only ${where} ${holders.length === 1 ? "holds" : "hold"}`];
  });
  return gaps.length === 0 ? null : `apart from ${gaps.join(" and ")}`;
}

function blockedTargets({ requested }: WarningContext, options: readonly TargetOption[]): InstallWarning[] {
  return options.flatMap((option) => {
    if (option.problem === null || option.skip !== null || !requested.has(option.id)) return [];
    return [warning("target-blocked", option.problem.message, option.problem.hint)];
  });
}

export function duplicateDrops(state: InstallState, ids: readonly string[]): { id: string; reason: string }[] {
  const chosen = new Set(ids);
  const installed = installedIds(state);
  const effective = new Set([...chosen, ...installed]);
  const claudeHooks = effective.has(targetId("hooks", "claude"));
  const hooks = HOOK_READERS.flatMap((reader) => {
    const id = targetId("hooks", reader);
    if (!claudeHooks || !chosen.has(id) || installed.has(id)) return [];
    const reason = `${agentInfo(state, reader).label} runs Claude Code's hooks from ${CLAUDE_HOOKS_FILE}`;
    return [{ id, reason }];
  });
  const skills = INSTALL_AGENT_NAMES.flatMap((reader) => {
    const id = targetId("skill", reader);
    const source = (SKILL_READERS[reader] ?? []).find((agent) => effective.has(targetId("skill", agent)));
    if (source === undefined || !chosen.has(id) || installed.has(id)) return [];
    const where = skillDirectory(state, source);
    const reason = `${agentInfo(state, reader).label} also reads ${where}, where ${agentInfo(state, source).label}'s copy is`;
    return [{ id, reason }];
  });
  return [...hooks, ...skills];
}

function checkRouting(state: InstallState, choice: RoutingChoice, initialising: boolean): void {
  if (!state.initialised && !initialising) {
    throw new UsageError(
      "Routing needs .ari/config.json, which does not exist yet",
      "Pass --init to create it in the same run, or run 'ari init' first",
    );
  }
  const known = new Set([...state.configured.map((agent) => agent.name), ...PRESET_NAMES]);
  for (const [flag, ref] of [
    ["--task-agent", choice.task],
    ["--review-agent", choice.review],
  ] as const) {
    if (known.has(ref.agent)) continue;
    throw new UsageError(
      `${flag} names "${ref.agent}", which is neither a configured agent nor a preset`,
      `Choose one of: ${[...known].join(", ")}`,
    );
  }
  const command = state.routing.reviewCommand;
  if (command === null) return;
  throw new Exit(
    `review.command (${command}) runs the review gate, so ari cannot also set review.agent`,
    `Remove review.command from ${CONFIG_FILE}, or leave the review agent out`,
    1,
    { tag: "ReviewCommandSet" },
  );
}

function agentOption(state: InstallState, agent: InstallAgent, kind: AgentKind, scope: InstallScope): TargetOption {
  const info = agentInfo(state, agent);
  const id = targetId(kind, agent);
  const where: InstallScope = kind === "hooks" ? "project" : scope;
  const base = { agent, elsewhere: null, file: null, id, kind, problem: null, scope: where, status: null };
  if (!info.kinds.includes(kind)) {
    return { ...base, skip: `ari has no ${KIND_LABELS[kind]} integration for ${info.label}` };
  }
  if (where === "user" && !info.userScope.includes(kind)) {
    return { ...base, skip: `${info.label} keeps user-scope MCP servers itself; run '${CLAUDE_USER_MCP_COMMAND}'` };
  }
  const target = findTarget(state, id, where);
  const otherScope: InstallScope = where === "user" ? "project" : "user";
  const other =
    kind === "hooks"
      ? undefined
      : state.targets.find((candidate) => candidate.id === id && candidate.scope === otherScope);
  const elsewhere = other !== undefined && isInstalled(other) ? other.scope : null;
  return { ...base, elsewhere, file: target.file, problem: target.problem, skip: null, status: target.status };
}

function gitOption(state: InstallState): TargetOption {
  const manager = state.hookManager;
  const base = { agent: null, elsewhere: null, id: GIT_TARGET, kind: "git" as const, scope: "project" as const };
  if (manager !== null) {
    return { ...base, file: state.gitHooksDirectory, problem: null, skip: managerMessage(manager.name), status: null };
  }
  return fromState(state, GIT_TARGET, "project");
}

function fromState(state: InstallState, id: string, scope: InstallScope): TargetOption {
  const target = findTarget(state, id, scope);
  const { agent, file, kind, problem, status } = target;
  return { agent, elsewhere: null, file, id, kind, problem, scope, skip: null, status };
}

function findTarget(state: InstallState, id: string, scope: InstallScope): TargetState {
  const target = state.targets.find((candidate) => candidate.id === id && candidate.scope === scope);
  if (target !== undefined) return target;
  throw new Error(`No detected state for ${id} in the ${scope} scope`);
}

function installedIds(state: InstallState): Set<string> {
  return new Set(state.targets.filter(isInstalled).map((target) => target.id));
}

function isInstalled(target: TargetState): boolean {
  return target.status !== "missing" && target.agent !== null;
}

function skillDirectory(state: InstallState, agent: InstallAgent): string {
  return findTarget(state, targetId("skill", agent), "project").file;
}

function managerMessage(name: string): string {
  return `${name} manages this repository's git hooks, so ari leaves them alone`;
}

function problemText(problem: Problem): string {
  return problem.hint.length === 0 ? problem.message : `${problem.message}. ${problem.hint}`;
}

function planned(
  id: string,
  agent: InstallAgent | null,
  kind: PlannedTarget["kind"],
  scope: InstallScope,
  file: string | null,
  skip: string | null,
): PlannedTarget {
  return { agent, file, id, kind, scope, skip };
}

function warning(code: InstallWarning["code"], message: string, fix: string, drop: string[] = []): InstallWarning {
  return { code, drop, fix, message };
}

function times(count: number): string {
  return count === 2 ? "twice" : `${count} times`;
}

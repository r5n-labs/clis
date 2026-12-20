import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Exit, UsageError } from "@r5n/cli-core";
import { AGENT_PRESETS, isTaskOnlyPreset, taskOnlyPresetError } from "../agents/presets";
import type { RoutingChoice } from "../agents/routing-setup";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { hiddenFix, hiddenText } from "../doctor/instructions";
import type { InstallScope } from "../integrations/scope";
import { claudeStateFixes } from "../legacy/claude-state";
import { legacyUninstallCommand } from "../legacy/detect";
import { SIGNING_TARGET } from "./signing";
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
  pending: boolean;
};

export type RoutingCandidate = { name: string; roles: readonly string[]; model: string | null; configured: boolean };

export const INSTALL_AGENT_NAMES: readonly InstallAgent[] = ["claude", "codex", "gemini", "cursor", "copilot"];
export const AGENT_KINDS: readonly AgentKind[] = ["hooks"];
export const KIND_LABELS: Readonly<Record<AgentKind, string>> = { hooks: "hooks" };
export const INSTALLED_ACTIONS: ReadonlySet<TargetAction> = new Set(["created", "updated", "unchanged"]);
export const CHANGED_ACTIONS: ReadonlySet<TargetAction> = new Set(["created", "updated"]);
export const CONFIG_TARGET = "config";
export const AGENTS_MD_TARGET = "agents-md";
export const GIT_TARGET = "git";

const CONFIG_FILE = ".ari/config.json";
const AGENTS_FILE = "AGENTS.md";
const CLAUDE_HOOKS_FILE = ".claude/settings.json";
export const HOOK_READERS: readonly InstallAgent[] = ["cursor", "copilot"];
const CLAUDE_AGENT: InstallAgent = "claude";
const PRESET_NAMES = AGENT_PRESETS.map((preset) => preset.name);
const ID_SEPARATOR = ":";
const PROJECT: InstallScope = "project";
const RUN_SETUP_TRUST_FIX =
  "A person reviews it with 'ari approve --config' and trusts it with 'ari approve --config --yes'";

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
  initialising: boolean,
): TargetOption[] {
  const agentsMd = state.initialised && !initialising ? [fromState(state, AGENTS_MD_TARGET)] : [];
  const perAgent = AGENT_KINDS.flatMap((kind) =>
    INSTALL_AGENT_NAMES.filter((agent) => agents.includes(agent)).map((agent) => agentOption(state, agent, kind)),
  );
  return [...agentsMd, ...perAgent, gitOption(state)];
}

function recommendedTargets(state: InstallState, agents: readonly InstallAgent[], initialising: boolean): string[] {
  const usable = targetOptions(state, agents, initialising).filter(
    (option) => option.skip === null && option.problem === null,
  );
  const ids = usable.map((option) => option.id);
  const drops = new Set(duplicateDrops(state, ids).map(({ id }) => id));
  return ids.filter((id) => !drops.has(id));
}

export function candidateTargets(
  state: InstallState,
  agents: readonly InstallAgent[],
  initialising: boolean,
): string[] {
  return targetOptions(state, agents, initialising).map((option) => option.id);
}

export function preselectedTargets(
  state: InstallState,
  agents: readonly InstallAgent[],
  initialising: boolean,
): string[] {
  const options = targetOptions(state, agents, initialising);
  const pending = new Set(options.filter((option) => option.pending).map((option) => option.id));
  return recommendedTargets(state, agents, initialising).filter((id) => pending.has(id));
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
  const options = targetOptions(state, answers.agents, initialising);
  const requested = new Set(answers.targets);
  const drops = answers.recommended ? duplicateDrops(state, answers.targets) : [];
  const dropped = new Map(drops.map(({ id, reason }) => [id, reason]));
  const configRow = initialising || answers.runSetup !== undefined;
  const config: PlannedTarget[] = [
    ...(configRow ? [planned(CONFIG_TARGET, null, "config", "project", CONFIG_FILE, null)] : []),
    ...(initialising ? [planned(AGENTS_MD_TARGET, null, "config", "project", AGENTS_FILE, null)] : []),
  ];
  const kinds = new Set(options.filter((option) => requested.has(option.id)).map((option) => option.kind));
  const chosen = options.flatMap((option): PlannedTarget[] => {
    const wanted = requested.has(option.id) || (option.skip !== null && kinds.has(option.kind));
    if (!wanted) return [];
    const blocked = answers.recommended && option.problem !== null ? problemText(option.problem) : null;
    const skip = option.skip ?? dropped.get(option.id) ?? blocked;
    return [planned(option.id, option.agent, option.kind, option.scope, option.file, skip)];
  });
  const routing = answers.routing === null ? [] : [planned("routing", null, "routing", "project", CONFIG_FILE, null)];
  const { runSetup, signing } = answers;
  const signed =
    signing === undefined ? [] : [planned(SIGNING_TARGET, null, "signing", "project", ALLOWED_SIGNERS_PATH, null)];
  return {
    init: initialising,
    pack: answers.pack,
    routing: answers.routing,
    targets: [...config, ...chosen, ...routing, ...signed],
    warnings: installWarnings(state, { ...answers, targets: answers.targets.filter((id) => !dropped.has(id)) }),
    ...(signing === undefined ? {} : { signing }),
    ...(runSetup === undefined ? {} : { runSetup }),
  };
}

export function installWarnings(state: InstallState, answers: InstallAnswers): InstallWarning[] {
  const options = targetOptions(state, answers.agents, answers.init);
  const requested = new Set(answers.targets);
  const usable = new Set(options.filter((option) => option.skip === null).map((option) => option.id));
  const installed = installedIds(state);
  const effective = new Set([...[...requested].filter((id) => usable.has(id)), ...installed]);
  const context: WarningContext = { answers, effective, installed, requested, state };
  return [
    ...missingBinaries(context),
    ...legacyIntegrations(context),
    ...hiddenAgentsMd(context),
    ...managedGitHooks(context),
    ...hooksTwice(context),
    ...untrackedHooks(context, options),
    ...untrustedRunSetup(context),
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

function legacyIntegrations({ state }: WarningContext): InstallWarning[] {
  const { claude, project, user } = state.legacy;
  const commands = [project, user].flatMap((findings) => legacyUninstallCommand(findings) ?? []);
  const fixes = [...commands, ...claudeStateFixes(claude)];
  if (fixes.length === 0) return [];
  const files = [...project.mcp, ...project.skills, ...user.mcp, ...user.skills];
  const servers = claude.length === 0 ? [] : ["an 'ari mcp serve' server in Claude Code's own state file"];
  const left = [...files, ...servers].join(", ");
  return [
    warning(
      "legacy-integrations",
      `ari 0.7 left integrations that start or name removed commands: ${left}`,
      `Run: ${fixes.join("; ")}`,
    ),
  ];
}

function hiddenAgentsMd({ answers, state }: WarningContext): InstallWarning[] {
  if (!answers.agents.includes(CLAUDE_AGENT)) return [];
  const block = state.targets.some((target) => target.id === AGENTS_MD_TARGET && target.status !== "missing");
  if (!block && !answers.init) return [];
  return state.instructions.map((hidden) => warning("agents-md-skipped", hiddenText(hidden), hiddenFix(hidden)));
}

function managedGitHooks({ requested, state }: WarningContext): InstallWarning[] {
  const manager = state.hookManager;
  if (manager === null || manager.runsAri || !requested.has(GIT_TARGET)) return [];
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
        : `Run 'ari uninstall --agent ${reader} --hooks', or leave out Claude Code's hooks`;
    const message = `${label} also runs Claude Code's hooks from ${CLAUDE_HOOKS_FILE}, so every ari hook would run twice there`;
    return [warning("hooks-twice", message, fix, drop)];
  });
}

function untrackedHooks({ requested, state }: WarningContext, options: readonly TargetOption[]): InstallWarning[] {
  const written = new Set(
    options
      .filter((option) => option.skip === null && option.problem === null && requested.has(option.id))
      .map((option) => option.id),
  );
  return state.targets.flatMap((target) => {
    if (target.kind !== "hooks" || target.untracked !== true || !written.has(target.id)) return [];
    return [
      warning(
        "hooks-untracked",
        `${target.file} is untracked and not ignored by git, so formatters and linters that walk the repository will read it`,
        `Commit ${target.file}, or add ${dirname(target.file)}/ to .gitignore`,
      ),
    ];
  });
}

function untrustedRunSetup({ answers, state }: WarningContext): InstallWarning[] {
  const argv = answers.runSetup;
  if (argv === undefined || isDeepStrictEqual(state.runSetup ?? [], [argv])) return [];
  return [
    warning(
      "run-setup-untrusted",
      `run.setup will start ${JSON.stringify(argv)} in every new run worktree, and ari runs it only once a person trusts it`,
      RUN_SETUP_TRUST_FIX,
    ),
  ];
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
  const claudeHooks = effective.has(targetId("hooks", CLAUDE_AGENT));
  return HOOK_READERS.flatMap((reader) => {
    const id = targetId("hooks", reader);
    if (!claudeHooks || !chosen.has(id) || installed.has(id)) return [];
    const reason = `${agentInfo(state, reader).label} runs Claude Code's hooks from ${CLAUDE_HOOKS_FILE}`;
    return [{ id, reason }];
  });
}

function checkRouting(state: InstallState, choice: RoutingChoice, initialising: boolean): void {
  if (!state.initialised && !initialising) {
    throw new UsageError(
      "Routing needs .ari/config.json, which does not exist yet",
      "Run 'ari install' first; it creates .ari/config.json",
    );
  }
  if (state.configInvalid) return;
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
  const reviewer = state.configured.find((agent) => agent.name === choice.review.agent);
  if (isTaskOnlyPreset(choice.review.agent) && !(reviewer?.roles.includes("review") ?? false)) {
    throw taskOnlyPresetError(choice.review.agent, `--review-agent ${choice.review.agent}`);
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

function agentOption(state: InstallState, agent: InstallAgent, kind: AgentKind): TargetOption {
  const info = agentInfo(state, agent);
  const id = targetId(kind, agent);
  const base = { agent, file: null, id, kind, pending: false, problem: null, scope: PROJECT, status: null };
  if (!info.kinds.includes(kind)) {
    return { ...base, skip: `ari has no ${KIND_LABELS[kind]} integration for ${info.label}` };
  }
  return { ...fromState(state, id), agent };
}

function gitOption(state: InstallState): TargetOption {
  const manager = state.hookManager;
  const base = { agent: null, id: GIT_TARGET, kind: "git" as const, pending: false, scope: PROJECT };
  if (manager !== null) {
    return { ...base, file: state.gitHooksDirectory, problem: null, skip: managerMessage(manager.name), status: null };
  }
  return fromState(state, GIT_TARGET);
}

function fromState(state: InstallState, id: string): TargetOption {
  const target = findTarget(state, id);
  const { agent, file, kind, problem, status } = target;
  const pending = status !== "current" || target.settingsPending === true;
  return { agent, file, id, kind, pending, problem, scope: PROJECT, skip: null, status };
}

function findTarget(state: InstallState, id: string): TargetState {
  const target = state.targets.find((candidate) => candidate.id === id);
  if (target !== undefined) return target;
  throw new Error(`No detected state for ${id}`);
}

function installedIds(state: InstallState): Set<string> {
  return new Set(state.targets.filter(isInstalled).map((target) => target.id));
}

function isInstalled(target: TargetState): boolean {
  return target.status !== "missing" && target.agent !== null;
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

import { Cancel, color, confirm, log, multiselect, note, select, text } from "@r5n/cli-core";
import type { AgentRef } from "../domain/types";
import type { RoutingChoice } from "../services/agents/routing-setup";
import { explicitTargets, type FlagAnswers } from "../services/install/answers";
import {
  AGENT_KINDS,
  AGENTS_MD_TARGET,
  agentInfo,
  CLAUDE_USER_MCP_COMMAND,
  duplicateDrops,
  GIT_TARGET,
  INSTALL_AGENT_NAMES,
  installWarnings,
  KIND_LABELS,
  preselectedTargets,
  type RoutingCandidate,
  relevantAgents,
  routingCandidates,
  type TargetOption,
  targetOptions,
} from "../services/install/planner";
import type { InstallAgent, InstallAnswers, InstallState } from "../services/install/types";
import type { InstallScope } from "../services/integrations/scope";
import { skillsFor } from "../services/skills/registry";
import { fitLine, versionOf, warningText } from "./install-render";

const DEFAULT_PACK = "basic";
const MINIMUM_ROUTING_AGENTS = 2;
const MODEL_PLACEHOLDER = "CLI default";

export async function promptAnswers(state: InstallState, fixed: FlagAnswers): Promise<InstallAnswers> {
  const { init, pack } = await setupStep(state, fixed);
  const agents = fixed.agents ?? (await agentsStep(state));
  showWarnings(state, { agents, init, scope: "project", targets: [] }, ["agent-not-found"]);
  const scope = fixed.scope ?? (await scopeStep(state, agents));
  if (scope === "user" && agents.includes("claude")) {
    warn(
      "Claude Code keeps user-scope MCP servers in its own state file, which ari does not edit",
      `Run: ${CLAUDE_USER_MCP_COMMAND}`,
    );
  }
  const targets =
    fixed.kinds === undefined ? await targetsStep(state, agents, scope, init) : explicitTargets(agents, fixed.kinds);
  const routing = fixed.routing ?? (await routingStep(state, agents, state.initialised || init));
  return { agents, init, pack, recommended: false, routing, scope, targets };
}

async function setupStep(state: InstallState, fixed: FlagAnswers): Promise<{ init: boolean; pack: string | null }> {
  const asked = fixed.init === true || fixed.pack !== undefined;
  if (state.initialised || asked) return { init: asked, pack: fixed.pack ?? null };
  warn(
    ".ari/config.json is missing, so ari is not set up in this repository",
    "Setting it up writes .ari/config.json and a short block in AGENTS.md",
  );
  const init = await confirm({ initialValue: true, message: "Set up ari in this repository?" });
  if (!init) {
    log.info(color.dim("Skipped. Routing needs the setup, so that step is skipped too."));
    return { init: false, pack: null };
  }
  const pack = await select({
    initialValue: DEFAULT_PACK,
    message: "Default methodology pack for new tasks",
    options: state.packs.map(({ description, name }) => ({ hint: description, label: name, value: name })),
  });
  return { init: true, pack: pack === DEFAULT_PACK ? null : pack };
}

async function agentsStep(state: InstallState): Promise<InstallAgent[]> {
  return multiselect<InstallAgent>({
    initialValues: relevantAgents(state),
    message: "Which agents do you use in this repository?",
    options: INSTALL_AGENT_NAMES.map((agent) => {
      const info = agentInfo(state, agent);
      const found = info.path === null ? "not on PATH" : versionOf(info);
      const support = info.support === "verified" ? "hooks verified" : "hooks in part";
      const extras = info.kinds.filter((kind) => kind !== "hooks").map((kind) => KIND_LABELS[kind]);
      return { hint: `${found} · ${[support, ...extras].join(", ")}`, label: info.label, value: agent };
    }),
    required: false,
  });
}

async function scopeStep(state: InstallState, agents: readonly InstallAgent[]): Promise<InstallScope> {
  if (!agents.some((agent) => agentInfo(state, agent).userScope.length > 0)) return "project";
  const claude = agents.includes("claude") ? "; Claude Code's MCP server stays per repository" : "";
  return select<InstallScope>({
    initialValue: "project",
    message: "Where should MCP servers and skills go?",
    options: [
      { hint: "commit them so the whole team gets them", label: "This repository", value: "project" },
      { hint: `every repository on this machine${claude}`, label: "Your home directory", value: "user" },
    ],
  });
}

async function targetsStep(
  state: InstallState,
  agents: readonly InstallAgent[],
  scope: InstallScope,
  init: boolean,
): Promise<string[]> {
  await gitManagerStep(state);
  const options = targetOptions(state, agents, scope, init).filter((option) => option.skip === null);
  for (const option of options.filter((candidate) => candidate.problem !== null)) {
    warn(option.problem?.message ?? "", option.problem?.hint ?? "");
  }
  const offered = options.filter((option) => option.problem === null);
  if (offered.length === 0) {
    log.info(color.dim("There is nothing to install for these agents."));
    return state.hookManager === null ? [] : [GIT_TARGET];
  }
  const ids = offered.map((option) => option.id);
  const covered = new Map(duplicateDrops(state, ids).map(({ id, reason }) => [id, reason]));
  const chosen = await multiselect<string>({
    initialValues: preselectedTargets(state, agents, scope, init),
    message: "What should ari install?",
    options: offered.map((option) => ({
      hint: covered.get(option.id) ?? optionHint(option),
      label: optionLabel(state, option),
      value: option.id,
    })),
    required: false,
  });
  const kept = await leaveOutDuplicates(state, { agents, init, scope, targets: chosen });
  return state.hookManager === null ? kept : [...kept, GIT_TARGET];
}

async function gitManagerStep(state: InstallState): Promise<void> {
  const manager = state.hookManager;
  if (manager === null) return;
  warn(
    `${manager.name} manages this repository's git hooks, so ari will not write .git/hooks`,
    "Add these lines to it, or commits and pushes skip ari's checks",
  );
  note(manager.lines.join("\n"), "Git hook lines", { format: (line) => line });
  const go = await confirm({ initialValue: true, message: "Continue without git hooks?" });
  if (!go) throw new Cancel();
}

async function leaveOutDuplicates(state: InstallState, draft: Draft): Promise<string[]> {
  let targets = [...draft.targets];
  const warnings = installWarnings(state, answersOf({ ...draft, targets })).filter(
    (warning) => warning.code === "hooks-twice" || warning.code === "skill-twice",
  );
  for (const warning of warnings) {
    warn(warning.message, warning.fix);
    if (warning.drop.length === 0) continue;
    const names = warning.drop.map((id) => targetLabel(state, id)).join(" and ");
    if (await confirm({ initialValue: true, message: `Leave out the ${names}?` })) {
      targets = targets.filter((id) => !warning.drop.includes(id));
    }
  }
  return targets;
}

async function routingStep(
  state: InstallState,
  agents: readonly InstallAgent[],
  ready: boolean,
): Promise<RoutingChoice | null> {
  const candidates = routingCandidates(state, agents);
  if (!ready || candidates.length < MINIMUM_ROUTING_AGENTS) return null;
  if (state.routing.reviewCommand !== null) {
    log.info(color.dim("Routing skipped: review.command runs the review gate, so ari leaves review.agent alone."));
    return null;
  }
  note(
    candidates.map((candidate) => candidateLine(state, candidate)).join("\n"),
    "Agents for 'ari run' and 'ari review'",
    { format: (line) => line },
  );
  const wanted = await confirm({
    initialValue: false,
    message: "Run tasks and reviews on different agents or models?",
  });
  if (!wanted) return null;
  const task = await pickAgent("Which agent implements tasks?", candidates, state.routing.task?.agent ?? null);
  const taskModel = await modelStep(`Model for ${task} on tasks`, sameAgent(state.routing.task, task));
  const others = candidates.find((candidate) => candidate.name !== task)?.name ?? null;
  const review = await pickAgent("Which agent reviews changes?", candidates, state.routing.review?.agent ?? others);
  const reviewModel = await modelStep(`Model for ${review} on reviews`, sameAgent(state.routing.review, review));
  return { review: { agent: review, model: reviewModel }, task: { agent: task, model: taskModel } };
}

async function pickAgent(
  message: string,
  candidates: readonly RoutingCandidate[],
  current: string | null,
): Promise<string> {
  const initial = candidates.some((candidate) => candidate.name === current) ? current : candidates[0]?.name;
  return select<string>({
    initialValue: initial ?? undefined,
    message,
    options: candidates.map((candidate) => ({
      hint: candidate.configured ? `configured, ${candidate.roles.join(" and ")}` : "preset",
      label: candidate.name,
      value: candidate.name,
    })),
  });
}

async function modelStep(message: string, current: string | null): Promise<string | null> {
  const answer = await text({ initialValue: current ?? "", message, placeholder: MODEL_PLACEHOLDER });
  const model = (answer ?? "").trim();
  return model.length === 0 ? null : model;
}

function sameAgent(ref: AgentRef | null, agent: string): string | null {
  return ref !== null && ref.agent === agent ? ref.model : null;
}

function candidateLine(state: InstallState, candidate: RoutingCandidate): string {
  const info = state.agents.find((agent) => agent.agent === candidate.name);
  const found =
    info === undefined ? "" : info.path === null ? color.dim("  not on PATH") : color.dim(`  ${versionOf(info)}`);
  const roles = candidate.configured ? `configured: ${candidate.roles.join(", ")}` : "preset, not configured yet";
  const model = candidate.model === null ? "" : color.dim(`  model ${candidate.model}`);
  return fitLine(`${candidate.name.padEnd(10)}${roles}${model}${found}`);
}

function optionHint(option: TargetOption): string | undefined {
  if (option.file === null) return undefined;
  return option.kind === "skill" ? `${option.file} · ${skillsFor(option.agent ?? "").length} skills` : option.file;
}

function optionLabel(state: InstallState, option: TargetOption): string {
  return `${targetLabel(state, option.id)}${statusSuffix(option)}`;
}

function targetLabel(state: InstallState, id: string): string {
  if (id === GIT_TARGET) return "Git hooks";
  if (id === AGENTS_MD_TARGET) return "AGENTS.md block";
  const [kind, agent] = id.split(":");
  const known = INSTALL_AGENT_NAMES.find((name) => name === agent);
  const what = AGENT_KINDS.find((candidate) => candidate === kind);
  const label = known === undefined ? (agent ?? "") : agentInfo(state, known).label;
  return `${label} ${what === undefined ? (kind ?? "") : KIND_LABELS[what]}`;
}

function statusSuffix(option: TargetOption): string {
  if (option.elsewhere !== null && option.status === "missing") return color.dim(` (${option.elsewhere} scope)`);
  if (option.status === "current") return color.green(" ✓");
  return option.status === "outdated" ? color.yellow(" ↑") : "";
}

type Draft = { agents: readonly InstallAgent[]; init: boolean; scope: InstallScope; targets: readonly string[] };

function answersOf(draft: Draft): InstallAnswers {
  return { ...draft, pack: null, recommended: false, routing: null };
}

function showWarnings(state: InstallState, draft: Draft, codes: readonly string[]): void {
  for (const warning of installWarnings(state, answersOf(draft))) {
    if (codes.includes(warning.code)) warn(warning.message, warning.fix);
  }
}

function warn(message: string, fix: string): void {
  log.warn(warningText(message, fix));
}

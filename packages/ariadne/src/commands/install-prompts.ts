import { Cancel, color, confirm, log, multiselect, note, select, text } from "@r5n/cli-core";
import { isModelName, modelNameProblem } from "../domain/model-name";
import type { AgentRef } from "../domain/types";
import type { RoutingChoice } from "../services/agents/routing-setup";
import { workingSigners } from "../services/decisions/allowed-signers";
import { type SetupResult, signingSetup } from "../services/decisions/git-signing";
import {
  explicitTargets,
  type FlagAnswers,
  needsSetup,
  signingOnly,
  signingOnlyAnswers,
  withRunSetup,
} from "../services/install/answers";
import {
  AGENT_KINDS,
  AGENTS_MD_TARGET,
  agentInfo,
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
import { SIGNING_QUESTION, signingOffer, usableSigning } from "../services/install/signing";
import type { InstallAgent, InstallAnswers, InstallState, WarningCode } from "../services/install/types";
import { insideRun } from "../services/run-marker";
import { fitLine, versionOf, warningText } from "./install-render";

const DEFAULT_PACK = "basic";
const MINIMUM_ROUTING_AGENTS = 2;
const MODEL_PLACEHOLDER = "CLI default";
const CANDIDATE_NAME_WIDTH = 10;
const CHOSEN_TARGET_WARNINGS: readonly WarningCode[] = ["hooks-untracked", "run-setup-untrusted"];

export async function promptAnswers(state: InstallState, fixed: FlagAnswers): Promise<InstallAnswers> {
  if (signingOnly(fixed)) return withChosenWarnings(state, signingOnlyAnswers(state, fixed));
  const { init, pack } = await setupStep(state, fixed);
  const agents = fixed.agents ?? (await agentsStep(state));
  showWarnings(state, { agents, init, targets: [] }, ["agent-not-found", "legacy-integrations", "agents-md-skipped"]);
  const targets =
    fixed.kinds === undefined ? await targetsStep(state, agents, init) : explicitTargets(agents, fixed.kinds);
  const routing = fixed.routing ?? (await routingStep(state, agents, state.initialised || init));
  const signing = fixed.signing === undefined ? await signingStep(state, state.initialised || init) : undefined;
  const answers = withRunSetup({ agents, init, pack, recommended: false, routing, targets }, fixed);
  return withChosenWarnings(state, signing === undefined ? answers : { ...answers, signing });
}

function withChosenWarnings(state: InstallState, answers: InstallAnswers): InstallAnswers {
  for (const warning of installWarnings(state, answers)) {
    if (CHOSEN_TARGET_WARNINGS.includes(warning.code)) warn(warning.message, warning.fix);
  }
  return answers;
}

async function signingStep(state: InstallState, ready: boolean): Promise<SetupResult | undefined> {
  if (!ready || state.configInvalid || state.signingRequired === true || insideRun()) return undefined;
  const result = await signingSetup(state.root);
  const setup = usableSigning(result, workingSigners(state.root));
  if (setup === null) return undefined;
  log.info(color.dim(signingOffer(setup)));
  return (await confirm({ initialValue: false, message: SIGNING_QUESTION })) ? result : undefined;
}

async function setupStep(state: InstallState, fixed: FlagAnswers): Promise<{ init: boolean; pack: string | null }> {
  const init = needsSetup(state, fixed);
  if (state.initialised || fixed.pack !== undefined) return { init, pack: fixed.pack ?? null };
  warn(
    ".ari/config.json is missing, so ari is not set up in this repository",
    "Setting it up writes .ari/config.json and a short block in AGENTS.md",
  );
  const pack = await select({
    initialValue: DEFAULT_PACK,
    message: "Default methodology pack for new tasks",
    options: state.packs.map(({ description, name }) => ({ hint: description, label: name, value: name })),
  });
  return { init, pack: pack === DEFAULT_PACK ? null : pack };
}

async function agentsStep(state: InstallState): Promise<InstallAgent[]> {
  return multiselect<InstallAgent>({
    initialValues: relevantAgents(state),
    message: "Which agents do you use in this repository?",
    options: INSTALL_AGENT_NAMES.map((agent) => {
      const info = agentInfo(state, agent);
      const found = info.path === null ? "not on PATH" : versionOf(info);
      const support = info.support === "verified" ? "hooks verified" : "hooks in part";
      return { hint: `${found} · ${support}`, label: info.label, value: agent };
    }),
    required: false,
  });
}

async function targetsStep(state: InstallState, agents: readonly InstallAgent[], init: boolean): Promise<string[]> {
  await gitManagerStep(state);
  const options = targetOptions(state, agents, init).filter((option) => option.skip === null);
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
    initialValues: preselectedTargets(state, agents, init),
    message: "What should ari install?",
    options: offered.map((option) => ({
      hint: covered.get(option.id) ?? optionHint(option),
      label: optionLabel(state, option),
      value: option.id,
    })),
    required: false,
  });
  const kept = await leaveOutDuplicates(state, { agents, init, targets: chosen });
  return state.hookManager === null ? kept : [...kept, GIT_TARGET];
}

async function gitManagerStep(state: InstallState): Promise<void> {
  const manager = state.hookManager;
  if (manager === null || manager.runsAri) return;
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
    (warning) => warning.code === "hooks-twice",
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
  const answer = await text({
    initialValue: current ?? "",
    message,
    placeholder: MODEL_PLACEHOLDER,
    validate: typedModelProblem,
  });
  const model = (answer ?? "").trim();
  return model.length === 0 ? null : model;
}

function typedModelProblem(value: string | undefined): string | undefined {
  const model = (value ?? "").trim();
  return model.length === 0 || isModelName(model) ? undefined : modelNameProblem("The model");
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
  return fitLine(`${candidate.name.padEnd(CANDIDATE_NAME_WIDTH)}${roles}${model}${found}`);
}

function optionHint(option: TargetOption): string | undefined {
  return option.file ?? undefined;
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
  if (option.status === "current" && !option.pending) return color.green(" ✓");
  return option.status === "missing" || option.status === null ? "" : color.yellow(" ↑");
}

type Draft = { agents: readonly InstallAgent[]; init: boolean; targets: readonly string[] };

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

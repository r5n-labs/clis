import { installCommand } from "../install/commands";
import { duplicateDrops, INSTALL_AGENT_NAMES, KIND_LABELS, targetId } from "../install/planner";
import { checkName } from "../install/self-check";
import type { InstallState, TargetState } from "../install/types";
import { type DoctorCheck, fail, pass, warn } from "./result";

const DOCTOR_COMMAND = "ari doctor";
const GIT_HOOKS = "git hooks";
const AGENTS = "agents";
const GIT_INSTALL_COMMAND = "ari hooks install --agent git";
const FALLBACK_COMMAND = "ari install";

export function targetChecks(targets: readonly TargetState[]): DoctorCheck[] {
  return targets.flatMap((target) => {
    const name = rowName(target);
    if (target.problem !== null) return [problemCheck(name, target)];
    if (target.status === "missing") return target.kind === "config" ? [missingBlock(name, target)] : [];
    if (target.status === "current") return [pass(name, currentDetail(target))];
    return [warn(name, outdatedDetail(target), fixOf(target))];
  });
}

export function coverageChecks(state: InstallState): DoctorCheck[] {
  const setUp = INSTALL_AGENT_NAMES.filter((agent) =>
    state.targets.some((target) => target.agent === agent && target.status !== "missing"),
  );
  const agents =
    setUp.length === 0
      ? [warn(AGENTS, "no agent is set up here: no hooks, MCP server or skill is installed", FALLBACK_COMMAND)]
      : setUp.flatMap((agent) => missingKinds(state, agent));
  return [...agents, ...gitCoverage(state)];
}

function missingKinds(state: InstallState, agent: (typeof INSTALL_AGENT_NAMES)[number]): DoctorCheck[] {
  const info = state.agents.find((candidate) => candidate.agent === agent);
  if (info === undefined) return [];
  return info.kinds.flatMap((kind) => {
    const installed = state.targets.some(
      (target) => target.agent === agent && target.kind === kind && target.status !== "missing",
    );
    if (installed) return [];
    const name = checkName({ agent, file: null, kind });
    const covered = duplicateDrops(state, [targetId(kind, agent)])[0];
    if (covered !== undefined) return [pass(name, `not needed: ${covered.reason}`)];
    const command = installCommand({ agent, kind, scope: "project" }) ?? FALLBACK_COMMAND;
    return [warn(name, `${info.label} has no ${KIND_LABELS[kind]} installed`, command)];
  });
}

function gitCoverage(state: InstallState): DoctorCheck[] {
  if (state.hookManager !== null) {
    return [pass(GIT_HOOKS, `${state.hookManager.name} manages them, so ari leaves them alone`)];
  }
  const git = state.targets.find((target) => target.id === "git");
  if (git === undefined || git.status !== "missing" || git.problem !== null) return [];
  return [
    warn(GIT_HOOKS, "not installed: commits and pushes are not checked against the task's scope", GIT_INSTALL_COMMAND),
  ];
}

function rowName(target: TargetState): string {
  const name = checkName(target);
  return target.scope === "user" ? `${name} (user)` : name;
}

function currentDetail(target: TargetState): string {
  if (target.kind === "git") return "pre-commit and pre-push run ari";
  if (target.kind === "skill") return `${target.file}: ${target.parts?.length ?? 0} skills`;
  return target.kind === "config" ? `${target.file} has the ari block` : target.file;
}

function outdatedDetail(target: TargetState): string {
  const parts = target.kind === "skill" ? (target.parts ?? []) : [];
  const missing = parts.filter((part) => part.status === "missing").map((part) => part.name);
  const outdated = parts.filter((part) => part.status === "outdated").map((part) => part.name);
  if (missing.length + outdated.length === 0) return `${target.file} is not what this ari installs now`;
  const said = [
    ...(missing.length === 0 ? [] : [`${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing`]),
    ...(outdated.length === 0 ? [] : [`${outdated.join(", ")} ${outdated.length === 1 ? "is" : "are"} outdated`]),
  ];
  return `${target.file}: ${said.join("; ")}`;
}

function problemCheck(name: string, target: TargetState): DoctorCheck {
  const message = target.problem?.message ?? "";
  const skillHint = target.kind === "skill" ? (target.problem?.hint ?? "") : "";
  if (skillHint.length > 0) return fail(name, message, skillHint);
  return fail(name, message, `Make ${target.file} a valid, readable file by hand, then run '${DOCTOR_COMMAND}' again`);
}

function missingBlock(name: string, target: TargetState): DoctorCheck {
  return warn(name, `${target.file} has no ari block, so agents are not told the loop`, fixOf(target));
}

function fixOf(target: TargetState): string {
  return installCommand(target) ?? FALLBACK_COMMAND;
}

import { existsSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { type InstallAction, settingsText } from "../hooks/settings-file";
import { installManagedFile, type ManagedFile, uninstallManagedFile } from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import {
  displayPath,
  type InstallScope,
  type IntegrationTarget,
  requireTarget,
  type ScopeBase,
} from "../integrations/scope";
import { SKILLS } from "./registry";
import { SKILL_FILE, SKILL_MARKER, type Skill } from "./template";

export type SkillAction = InstallAction | "refused";
export type SkillChange = {
  agent: string;
  file: string;
  scope: InstallScope;
  skill: string;
  action: SkillAction;
  reason?: string;
};

export type SkillTarget = IntegrationTarget & { project: string; user: string };

const RECEIPTS_STORE = "skills.json";

export const SKILL_TARGETS: readonly SkillTarget[] = [
  { agent: "claude", label: "Claude Code", project: ".claude/skills", user: ".claude/skills" },
  { agent: "codex", label: "Codex CLI", project: ".agents/skills", user: ".agents/skills" },
  { agent: "gemini", label: "Gemini CLI", project: ".gemini/skills", user: ".gemini/skills" },
  { agent: "cursor", label: "Cursor", project: ".cursor/skills", user: ".cursor/skills" },
];

export function skillTarget(name: string): SkillTarget {
  return requireTarget(SKILL_TARGETS, name, "skill");
}

export function skillFile(target: SkillTarget, scope: InstallScope, skill: string): string {
  return join(target[scope], skill, SKILL_FILE);
}

export function skillManagedFile(target: SkillTarget, scope: ScopeBase, skill: Skill): ManagedFile {
  return managedFile(target, scope, skill);
}

export function skillOfFile(scope: ScopeBase, file: string): { target: SkillTarget; skill: Skill } | null {
  for (const target of SKILL_TARGETS) {
    const skill = SKILLS.find((candidate) => skillFile(target, scope.scope, candidate.name) === file);
    if (skill !== undefined) return { skill, target };
  }
  return null;
}

export function installSkills(target: SkillTarget, scope: ScopeBase, skills: readonly Skill[] = SKILLS): SkillChange[] {
  return skills.map((skill) => {
    const managed = managedFile(target, scope, skill);
    const before = settingsText(managed.base, managed.file);
    if (before !== null && !managed.managed(before)) {
      return { ...describe(target, scope, skill), action: "refused", reason: refusal(scope, managed.file) };
    }
    return { ...describe(target, scope, skill), action: installManagedFile(managed) };
  });
}

export function uninstallSkills(
  target: SkillTarget,
  scope: ScopeBase,
  skills: readonly Skill[] = SKILLS,
): SkillChange[] {
  return skills.map((skill) => {
    const managed = managedFile(target, scope, skill);
    const action = uninstallManagedFile(managed);
    if (action === "removed") removeEmptyDirectories(scope.base, dirname(managed.file));
    return { ...describe(target, scope, skill), action };
  });
}

export function requireWritten(changes: readonly SkillChange[], agent: string): void {
  const refused = changes.filter((change) => change.action === "refused");
  const [first] = refused;
  if (first === undefined) return;
  const message =
    refused.length === 1
      ? (first.reason ?? "")
      : `${refused.length} skills exist and ari did not write them: ${refused.map((change) => change.file).join(", ")}`;
  throw new Exit(message, refusalHint(refused.length, agent));
}

export function refusalHint(count: number, agent: string): string {
  const what = count === 1 ? "that skill" : "those skills";
  return `Move or remove ${what}, then run 'ari skills install --agent ${agent}' again`;
}

export function combineActions(actions: readonly InstallAction[]): InstallAction {
  if (actions.every((action) => action === "unchanged")) return "unchanged";
  if (actions.every((action) => action === "created")) return "created";
  if (actions.every((action) => action === "removed")) return "removed";
  return "updated";
}

export function combineRemoved(parts: readonly Removed[]): Removed {
  const changed = parts.filter((part) => part.action !== "unchanged");
  if (changed.length === 0) return { action: "unchanged", restored: null };
  const restored = changed.map((part) => part.restored);
  return {
    action: changed.every((part) => part.action === "removed") ? "removed" : "updated",
    restored: restored.find((how) => how === "original") ?? restored.find((how) => how !== null) ?? null,
  };
}

function describe(
  target: SkillTarget,
  scope: ScopeBase,
  skill: Skill,
): Pick<SkillChange, "agent" | "file" | "scope" | "skill"> {
  const file = displayPath(scope.scope, skillFile(target, scope.scope, skill.name));
  return { agent: target.agent, file, scope: scope.scope, skill: skill.name };
}

function refusal(scope: ScopeBase, file: string): string {
  return `${displayPath(scope.scope, file)} exists and ari did not write it`;
}

function managedFile(target: SkillTarget, scope: ScopeBase, skill: Skill): ManagedFile {
  const file = skillFile(target, scope.scope, skill.name);
  const managed = (text: string | null): boolean => (text ?? "").includes(SKILL_MARKER);
  return {
    base: scope.base,
    file,
    install: (text) => {
      if (text === null || managed(text)) return skill.text;
      throw new Exit(refusal(scope, file), refusalHint(1, target.agent));
    },
    managed,
    receipts: { directory: scope.receipts, store: RECEIPTS_STORE },
    remove: () => null,
  };
}

function removeEmptyDirectories(base: string, directory: string): void {
  const path = join(base, directory);
  if (directory === "." || !existsSync(path) || readdirSync(path).length > 0) return;
  rmdirSync(path);
  removeEmptyDirectories(base, dirname(directory));
}

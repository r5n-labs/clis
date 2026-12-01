import { existsSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { InstallAction } from "../hooks/settings-file";
import { installManagedFile, type ManagedFile, managedState, uninstallManagedFile } from "../integrations/managed-file";
import {
  displayPath,
  type InstallScope,
  type IntegrationTarget,
  requireTarget,
  type ScopeBase,
  type ScopedFile,
} from "../integrations/scope";
import { SKILL_FILE, SKILL_MARKER, SKILL_NAME, skillText } from "./template";

export type SkillChange = { agent: string; scope: InstallScope; file: string; action: InstallAction; skill: string };
export type SkillAgentSummary = { agent: string; label: string; files: ScopedFile[] };

export type SkillTarget = IntegrationTarget & { project: string; user: string };

const RECEIPTS_STORE = "skills.json";

function skillPath(directory: string): string {
  return join(directory, SKILL_NAME, SKILL_FILE);
}

export const SKILL_TARGETS: readonly SkillTarget[] = [
  { agent: "claude", label: "Claude Code", project: skillPath(".claude/skills"), user: skillPath(".claude/skills") },
  { agent: "codex", label: "Codex CLI", project: skillPath(".agents/skills"), user: skillPath(".agents/skills") },
  { agent: "gemini", label: "Gemini CLI", project: skillPath(".gemini/skills"), user: skillPath(".gemini/skills") },
  { agent: "cursor", label: "Cursor", project: skillPath(".cursor/skills"), user: skillPath(".cursor/skills") },
];

export function skillTarget(name: string): SkillTarget {
  return requireTarget(SKILL_TARGETS, name, "skill");
}

export function skillManagedFile(target: SkillTarget, scope: ScopeBase): ManagedFile {
  return managedFile(target, scope);
}

export function installSkill(target: SkillTarget, scope: ScopeBase): SkillChange {
  const managed = managedFile(target, scope);
  return { ...describe(target, scope), action: installManagedFile(managed) };
}

export function uninstallSkill(target: SkillTarget, scope: ScopeBase): SkillChange {
  const managed = managedFile(target, scope);
  const action = uninstallManagedFile(managed);
  if (action === "removed") removeEmptyDirectories(scope.base, dirname(managed.file));
  return { ...describe(target, scope), action };
}

export function skillSummaries(project: ScopeBase, user: ScopeBase): SkillAgentSummary[] {
  return SKILL_TARGETS.map((target) => ({
    agent: target.agent,
    files: [project, user].map((scope) => ({
      file: displayPath(scope.scope, target[scope.scope]),
      installed: managedState(managedFile(target, scope)),
      scope: scope.scope,
    })),
    label: target.label,
  }));
}

function describe(target: SkillTarget, scope: ScopeBase): Omit<SkillChange, "action"> {
  const file = displayPath(scope.scope, target[scope.scope]);
  return { agent: target.agent, file, scope: scope.scope, skill: SKILL_NAME };
}

function managedFile(target: SkillTarget, scope: ScopeBase): ManagedFile {
  const file = target[scope.scope];
  const managed = (text: string | null): boolean => (text ?? "").includes(SKILL_MARKER);
  return {
    base: scope.base,
    file,
    install: (text) => {
      if (text === null || managed(text)) return skillText();
      throw new Exit(
        `${displayPath(scope.scope, file)} exists and ari did not write it`,
        `Move or remove that skill, then run 'ari skills install --agent ${target.agent}' again`,
      );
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

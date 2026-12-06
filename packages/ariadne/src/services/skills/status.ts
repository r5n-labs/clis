import { settingsText } from "../hooks/settings-file";
import { managedState } from "../integrations/managed-file";
import { displayPath, type InstallScope, type ScopeBase } from "../integrations/scope";
import { SKILL_TARGETS, type SkillTarget, skillFile, skillManagedFile } from "./install";
import { skillsFor } from "./registry";
import type { Skill } from "./template";

export type SkillFileState = { scope: InstallScope; skill: string; file: string; installed: boolean; current: boolean };
export type SkillAgentSummary = { agent: string; label: string; files: SkillFileState[] };

export function skillStates(
  target: SkillTarget,
  scope: ScopeBase,
  skills: readonly Skill[] = skillsFor(target.agent),
): SkillFileState[] {
  return skills.map((skill) => {
    const managed = skillManagedFile(target, scope, skill);
    const installed = managedState(managed);
    return {
      current: installed && settingsText(managed.base, managed.file) === skill.text,
      file: displayPath(scope.scope, skillFile(target, scope.scope, skill.name)),
      installed,
      scope: scope.scope,
      skill: skill.name,
    };
  });
}

export function skillSummaries(project: ScopeBase, user: ScopeBase): SkillAgentSummary[] {
  return SKILL_TARGETS.map((target) => ({
    agent: target.agent,
    files: [project, user].flatMap((scope) => skillStates(target, scope)),
    label: target.label,
  }));
}

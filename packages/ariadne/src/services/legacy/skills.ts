import { existsSync, readdirSync, realpathSync, rmdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { RemovableFile } from "../integrations/managed-file";
import type { ScopeBase } from "../integrations/scope";

export type LegacySkillTarget = { agent: string; label: string; directory: string };
export type SkillPlace = "in-place" | "linked" | "foreign";

export const SKILL_FILE = "SKILL.md";
export const SKILL_MARKER = "<!-- ari:managed by 'ari skills install'; 'ari skills uninstall' removes it -->";
export const SKILLS_RECEIPTS = "skills.json";

const SHARED_SKILLS = [
  "ariadne",
  "ariadne-design",
  "ariadne-contract",
  "ariadne-implement",
  "ariadne-review",
  "ariadne-memory",
];
const CLAUDE_AGENT = "claude";
const SETUP_SKILL = "ariadne-setup";
const PARENT_DIRECTORY = "..";

export const LEGACY_SKILL_TARGETS: readonly LegacySkillTarget[] = [
  { agent: "claude", directory: ".claude/skills", label: "Claude Code" },
  { agent: "codex", directory: ".agents/skills", label: "Codex CLI" },
  { agent: "gemini", directory: ".gemini/skills", label: "Gemini CLI" },
  { agent: "cursor", directory: ".cursor/skills", label: "Cursor" },
];

export function legacySkillTarget(agent: string): LegacySkillTarget | undefined {
  return LEGACY_SKILL_TARGETS.find((target) => target.agent === agent);
}

export function legacySkillNames(agent: string): readonly string[] {
  return agent === CLAUDE_AGENT ? [...SHARED_SKILLS, SETUP_SKILL] : SHARED_SKILLS;
}

export function legacySkillPath(target: LegacySkillTarget, name: string): string {
  return join(target.directory, name, SKILL_FILE);
}

export function isAriSkill(text: string | null): boolean {
  return (text ?? "").includes(SKILL_MARKER);
}

export function legacySkillFiles(target: LegacySkillTarget, scope: ScopeBase): RemovableFile[] {
  return legacySkillNames(target.agent).map((name) => ({
    base: scope.base,
    file: legacySkillPath(target, name),
    managed: isAriSkill,
    receipts: { directory: scope.receipts, store: SKILLS_RECEIPTS },
    remove: () => null,
  }));
}

export function skillPlace(file: Pick<RemovableFile, "base" | "file">, agent: string): SkillPlace {
  const directory = dirname(file.file);
  const path = join(file.base, directory);
  if (!existsSync(path)) return "in-place";
  const base = realpathSync(file.base);
  const real = realpathSync(path);
  if (real === join(base, directory)) return "in-place";
  if (!within(base, real)) return "foreign";
  const others = LEGACY_SKILL_TARGETS.filter((target) => target.agent !== agent).flatMap((target) =>
    skillDirectories(base, target),
  );
  return others.some((other) => within(other, real)) ? "foreign" : "linked";
}

function skillDirectories(base: string, target: LegacySkillTarget): string[] {
  const path = join(base, target.directory);
  if (!existsSync(path)) return [path];
  const skills = legacySkillNames(target.agent)
    .map((name) => join(path, name))
    .filter((directory) => existsSync(directory))
    .map((directory) => realpathSync(directory));
  return [path, realpathSync(path), ...skills];
}

function within(parent: string, path: string): boolean {
  const rest = relative(parent, path);
  return rest !== PARENT_DIRECTORY && !rest.startsWith(`${PARENT_DIRECTORY}${sep}`) && !isAbsolute(rest);
}

export function removeEmptyDirectories(base: string, directory: string): void {
  const path = join(base, directory);
  if (directory === "." || !existsSync(path) || readdirSync(path).length > 0) return;
  rmdirSync(path);
  removeEmptyDirectories(base, dirname(directory));
}

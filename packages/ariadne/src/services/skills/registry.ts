import { UsageError } from "@r5n/cli-core";
import { ARIADNE_SKILL } from "./content/ariadne";
import { CONTRACT_SKILL } from "./content/contract";
import { DESIGN_SKILL } from "./content/design";
import { IMPLEMENT_SKILL } from "./content/implement";
import { MEMORY_SKILL } from "./content/memory";
import { REVIEW_SKILL } from "./content/review";
import { SETUP_SKILL as SETUP_DEFINITION } from "./content/setup";
import { renderSkill, type Skill } from "./template";

export const SETUP_SKILL: Skill = renderSkill(SETUP_DEFINITION);

export const SKILLS: readonly Skill[] = [
  ...[ARIADNE_SKILL, DESIGN_SKILL, CONTRACT_SKILL, IMPLEMENT_SKILL, REVIEW_SKILL, MEMORY_SKILL].map(renderSkill),
  SETUP_SKILL,
];

export function skillsFor(agent: string): readonly Skill[] {
  return SKILLS.filter((skill) => skill.agents === null || skill.agents.includes(agent));
}

export function requireSkills(names: readonly string[], agent: string): readonly Skill[] {
  const available = skillsFor(agent);
  if (names.length === 0) return available;
  const unknown = names.find((name) => !SKILLS.some((skill) => skill.name === name));
  if (unknown !== undefined) {
    const known = available.map((skill) => skill.name);
    throw new UsageError(`ari has no skill named "${unknown}"`, `Choose one of: ${known.join(", ")}`);
  }
  const withheld = SKILLS.find((skill) => names.includes(skill.name) && !available.includes(skill));
  if (withheld !== undefined) {
    const owners = withheld.agents ?? [];
    throw new UsageError(
      `ari does not install the skill "${withheld.name}" for ${agent}`,
      `It is for ${owners.join(", ")} only`,
    );
  }
  return available.filter((skill) => names.includes(skill.name));
}

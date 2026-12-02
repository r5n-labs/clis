import { UsageError } from "@r5n/cli-core";
import { ARIADNE_SKILL } from "./content/ariadne";
import { CONTRACT_SKILL } from "./content/contract";
import { DESIGN_SKILL } from "./content/design";
import { IMPLEMENT_SKILL } from "./content/implement";
import { MEMORY_SKILL } from "./content/memory";
import { REVIEW_SKILL } from "./content/review";
import { renderSkill, type Skill } from "./template";

export const SKILLS: readonly Skill[] = [
  ARIADNE_SKILL,
  DESIGN_SKILL,
  CONTRACT_SKILL,
  IMPLEMENT_SKILL,
  REVIEW_SKILL,
  MEMORY_SKILL,
].map(renderSkill);

export function requireSkills(names: readonly string[]): readonly Skill[] {
  if (names.length === 0) return SKILLS;
  const known = SKILLS.map((skill) => skill.name);
  const unknown = names.find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new UsageError(`ari has no skill named "${unknown}"`, `Choose one of: ${known.join(", ")}`);
  }
  return SKILLS.filter((skill) => names.includes(skill.name));
}

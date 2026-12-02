export const SKILL_FILE = "SKILL.md";
export const SKILL_MARKER = "<!-- ari:managed by 'ari skills install'; 'ari skills uninstall' removes it -->";

export type SkillDefinition = { name: string; description: string; body: string };
export type Skill = { name: string; description: string; text: string };

export function renderSkill({ body, description, name }: SkillDefinition): Skill {
  const head = ["---", `name: ${name}`, `description: ${description}`, "---", SKILL_MARKER, ""].join("\n");
  return { description, name, text: `${head}\n${body}\n` };
}

export const SKILL_FILE = "SKILL.md";
export const SKILL_MARKER = "<!-- ari:managed by 'ari skills install'; 'ari skills uninstall' removes it -->";

export type SkillDefinition = {
  name: string;
  description: string;
  body: string;
  personOnly?: boolean;
  agents?: readonly string[];
};
export type Skill = {
  name: string;
  description: string;
  text: string;
  personOnly: boolean;
  agents: readonly string[] | null;
};

const PERSON_ONLY_KEY = "disable-model-invocation: true";

export function renderSkill({ agents, body, description, name, personOnly = false }: SkillDefinition): Skill {
  const keys = ["---", `name: ${name}`, `description: ${description}`, ...(personOnly ? [PERSON_ONLY_KEY] : []), "---"];
  const head = [...keys, SKILL_MARKER, ""].join("\n");
  return { agents: agents ?? null, description, name, personOnly, text: `${head}\n${body}\n` };
}

export const SECTION_NAMES = [
  "Problem",
  "Context",
  "Options",
  "Decision",
  "Acceptance criteria",
  "Scope",
  "Risks and open questions",
];
export const FEATURE_CRITERIA = "- AC-1: The feature file exists\n- AC-2: The feature file is documented";

export function designText(
  title: string,
  bodies: Record<string, string>,
  filler = (name: string): string => `Text about ${name.toLowerCase()}.`,
): string {
  const sections = SECTION_NAMES.map((name) => `## ${name}\n${bodies[name] ?? filler(name)}`);
  return `# ${title}\n\n${sections.join("\n\n")}\n`;
}

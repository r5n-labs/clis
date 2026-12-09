import { headingKey, type MarkdownSection, readSections } from "./markdown-sections";

export type DesignRequirements = { sections: readonly string[]; traceable: boolean };

export type DesignReading = {
  text: string;
  path: string;
  contractPath: string;
  criteria: readonly string[];
  requirements: DesignRequirements;
};

export type DesignReport = { problems: string[]; filled: number; traced: number };

export const DESIGN_PLACEHOLDER = "TODO(ari): write this section";
export const ACCEPTANCE_CRITERIA_SECTION = "Acceptance criteria";
export const DESIGN_SECTIONS: readonly string[] = [
  "Problem",
  "Context",
  "Options",
  "Decision",
  ACCEPTANCE_CRITERIA_SECTION,
  "Scope",
  "Risks and open questions",
];

const SECTION_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  Context: [
    "What already exists that this design has to respect.",
    "List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.",
  ],
  Decision: ["The option you chose, and why it beats the others."],
  Options: ["Two or more ways to solve the problem, each with what it costs."],
  Problem: ["What is wrong or missing, for whom, and what happens today."],
  "Risks and open questions": ["What could go wrong and what you could not settle; write None if nothing."],
  Scope: ["The files and areas the change touches and what it leaves alone; keep it inside the contract's scope."],
  [ACCEPTANCE_CRITERIA_SECTION]: [
    "One line per criterion of the contract, written as - AC-1: what must be true.",
    "The ids must be exactly the ids of the contract's criteria.",
  ],
};
const GENERIC_INSTRUCTION = ["Fill this section."];
const WHITESPACE = /\s+/g;
const COMMENT_MARKERS = /<!--|-->/g;
const CRITERION_LINE = /^[-*+][ \t]+([^\s:]+):(?=\s|$)/;

export function designTemplate(title: string, required: readonly string[] = []): string {
  const known = new Set(DESIGN_SECTIONS.map(headingKey));
  const extra = required.filter((name) => !known.has(headingKey(name)));
  const sections = [...DESIGN_SECTIONS, ...extra].map(sectionTemplate);
  const heading = title.replace(COMMENT_MARKERS, "").replace(WHITESPACE, " ").trim();
  return `# ${heading}\n\n${sections.join("\n\n")}\n`;
}

export function designReport(reading: DesignReading): DesignReport {
  const { requirements } = reading;
  const { sections, unclosedComment } = readSections(reading.text);
  const unclosed =
    unclosedComment === null
      ? []
      : [`Close the HTML comment that starts at line ${unclosedComment} of ${reading.path} with -->`];
  const found = requirements.sections.flatMap((name) => sectionProblem(name, sections, reading.path));
  const traced = requirements.traceable ? traceability(sections, reading) : { ids: 0, problems: [] };
  return {
    filled: requirements.sections.length - found.length,
    problems: [...unclosed, ...found, ...traced.problems],
    traced: traced.ids,
  };
}

function sectionTemplate(name: string): string {
  const instruction = (SECTION_INSTRUCTIONS[name] ?? GENERIC_INSTRUCTION).join("\n");
  return `## ${name}\n<!--\n${instruction}\n-->\n${DESIGN_PLACEHOLDER}`;
}

function sectionProblem(name: string, sections: readonly MarkdownSection[], path: string): string[] {
  const found = sections.filter((section) => section.key === headingKey(name));
  if (found.length === 0) return [`Add the section '${name}' to ${path}`];
  if (found.length > 1)
    return [`The section '${name}' appears ${found.length} times in ${path}; keep one and merge the rest`];
  const body = found[0]?.body ?? "";
  if (body.includes(DESIGN_PLACEHOLDER)) {
    return [`Fill the section '${name}' in ${path}: replace the placeholder '${DESIGN_PLACEHOLDER}'`];
  }
  return body.trim().length === 0 ? [`Fill the section '${name}' in ${path}`] : [];
}

function traceability(
  sections: readonly MarkdownSection[],
  reading: DesignReading,
): { ids: number; problems: string[] } {
  const key = headingKey(ACCEPTANCE_CRITERIA_SECTION);
  const listed = sections
    .filter((section) => section.key === key)
    .flatMap((section) => section.prose.flatMap(criterionId));
  const { contractPath, criteria, path } = reading;
  const known = new Set(criteria);
  const present = new Set(listed);
  const missing = criteria.filter((id) => !present.has(id));
  const unknown = [...present].filter((id) => !known.has(id));
  const repeated = [...present].filter((id) => listed.filter((other) => other === id).length > 1);
  const problems = [
    ...missing.map(
      (id) =>
        `Add '- ${id}: <what must be true>' under '${ACCEPTANCE_CRITERIA_SECTION}' in ${path}; the contract has ${id}`,
    ),
    ...unknown.map(
      (id) =>
        `Remove ${id} from '${ACCEPTANCE_CRITERIA_SECTION}' in ${path}, or add it to the criteria of ${contractPath}; the contract lacks ${id}`,
    ),
    ...repeated.map(
      (id) => `Keep one line for ${id} under '${ACCEPTANCE_CRITERIA_SECTION}' in ${path}; it appears more than once`,
    ),
  ];
  return { ids: criteria.length - missing.length, problems };
}

function criterionId(line: string): string[] {
  const id = CRITERION_LINE.exec(line)?.[1];
  return id === undefined ? [] : [id];
}

import { describe, expect, test } from "bun:test";
import {
  ACCEPTANCE_CRITERIA_SECTION,
  DESIGN_PLACEHOLDER,
  DESIGN_SECTIONS,
  type DesignReading,
  designReport,
  designTemplate,
} from "../../src/domain/design";
import { readSections } from "../../src/domain/markdown-sections";

const PATH = ".ari/designs/x.md";
const CONTRACT = ".ari/tasks/x.md";

function filled(overrides: Record<string, string> = {}, title = "Add the thing"): string {
  const sections = DESIGN_SECTIONS.map((name) => {
    const body =
      overrides[name] ?? (name === ACCEPTANCE_CRITERIA_SECTION ? "- AC-1: first\n- AC-2: second" : `Text of ${name}.`);
    return `## ${name}\n${body}`;
  });
  return `# ${title}\n\n${sections.join("\n\n")}\n`;
}

function reading(text: string, overrides: Partial<DesignReading> = {}): DesignReading {
  return {
    contractPath: CONTRACT,
    criteria: ["AC-1", "AC-2"],
    path: PATH,
    requirements: { sections: DESIGN_SECTIONS, traceable: true },
    text,
    ...overrides,
  };
}

describe("designTemplate", () => {
  test("holds every section once, each with an instruction comment and the placeholder as its body", () => {
    const { sections } = readSections(designTemplate("  Add   the\nthing "));

    expect(designTemplate("  Add   the\nthing ")).toStartWith("# Add the thing\n\n## Problem\n<!--\n");
    expect(sections.map((section) => section.heading)).toEqual([...DESIGN_SECTIONS]);
    expect(sections.map((section) => section.body.trim())).toEqual(DESIGN_SECTIONS.map(() => DESIGN_PLACEHOLDER));
  });

  test("keeps a title that holds comment markers from hiding the sections", () => {
    const template = designTemplate("Support <!-- and --> in titles");

    expect(template).toStartWith("# Support and in titles\n");
    expect(readSections(template)).toMatchObject({ unclosedComment: null });
    expect(readSections(template).sections).toHaveLength(DESIGN_SECTIONS.length);
  });

  test("tells the agent to list the knowledge entries it consulted by id", () => {
    expect(designTemplate("T")).toContain("List the committed knowledge entries you consulted by id");
  });

  test("appends the sections that a pack requires beyond its own", () => {
    const { sections } = readSections(designTemplate("T", ["rollout", "Decision", "Open Questions"]));

    expect(sections.map((section) => section.heading).slice(DESIGN_SECTIONS.length)).toEqual([
      "rollout",
      "Open Questions",
    ]);
  });

  test("fails every section of its own gate until it is filled in", () => {
    const report = designReport(reading(designTemplate("T")));

    expect(report.filled).toBe(0);
    expect(report.problems.slice(0, DESIGN_SECTIONS.length)).toEqual(
      DESIGN_SECTIONS.map(
        (name) => `Fill the section '${name}' in ${PATH}: replace the placeholder '${DESIGN_PLACEHOLDER}'`,
      ),
    );
  });
});

describe("designReport sections", () => {
  test("passes a design whose required sections all have a body", () => {
    expect(designReport(reading(filled()))).toEqual({ filled: DESIGN_SECTIONS.length, problems: [], traced: 2 });
  });

  test("asks for a missing section and an empty section by name, together", () => {
    const text = filled({ Decision: "" }).replace("## Options\nText of Options.\n\n", "");

    expect(designReport(reading(text)).problems).toEqual([
      `Add the section 'Options' to ${PATH}`,
      `Fill the section 'Decision' in ${PATH}`,
    ]);
  });

  test("counts a body of only whitespace, comments and an empty fence-free gap as empty", () => {
    const text = filled({ Problem: "  \n<!-- a note -->\n\t\n<!--\nmore\n-->\n" });

    expect(designReport(reading(text)).problems).toEqual([`Fill the section 'Problem' in ${PATH}`]);
  });

  test("counts a body with the placeholder as empty even when it has other text", () => {
    const text = filled({ Problem: `Some text.\n${DESIGN_PLACEHOLDER}` });

    expect(designReport(reading(text)).problems).toEqual([
      `Fill the section 'Problem' in ${PATH}: replace the placeholder '${DESIGN_PLACEHOLDER}'`,
    ]);
  });

  test("ignores a placeholder that only a comment mentions", () => {
    const text = filled({ Problem: `<!-- ${DESIGN_PLACEHOLDER} -->\nThe real text.` });

    expect(designReport(reading(text)).problems).toEqual([]);
  });

  test("counts fenced code as content", () => {
    expect(designReport(reading(filled({ Decision: "```\nuse a map\n```" }))).problems).toEqual([]);
  });

  test("does not see a heading inside fenced code as a section", () => {
    const text = filled({ Decision: "```md\n## Options\n```" }).replace("## Options\nText of Options.\n\n", "");

    expect(designReport(reading(text)).problems).toEqual([`Add the section 'Options' to ${PATH}`]);
  });

  test("does not count a deeper heading as a section", () => {
    const text = filled().replace("## Options\n", "### Options\n");

    expect(designReport(reading(text)).problems).toEqual([`Add the section 'Options' to ${PATH}`]);
  });

  test("matches headings by case and spacing and ignores trailing spaces and closing hashes", () => {
    const text = filled()
      .replace("## Decision", "##   decision   ##  ")
      .replace("## Risks and open questions", "## RISKS  AND OPEN QUESTIONS");

    expect(designReport(reading(text)).problems).toEqual([]);
  });

  test("reads CRLF line endings", () => {
    expect(designReport(reading(filled().replaceAll("\n", "\r\n"))).problems).toEqual([]);
  });

  test("refuses a heading that appears twice, even when both have a body", () => {
    const text = `${filled()}\n## Decision\nA second decision.\n`;

    expect(designReport(reading(text)).problems).toEqual([
      `The section 'Decision' appears 2 times in ${PATH}; keep one and merge the rest`,
    ]);
  });

  test("names an HTML comment that never closes, which hides the sections after it", () => {
    const text = `${filled().replace("## Decision", "<!-- reminder\n## Decision")}`;
    const { problems } = designReport(reading(text));
    const line = text.split("\n").findIndex((candidate) => candidate.startsWith("<!--")) + 1;

    expect(problems[0]).toBe(`Close the HTML comment that starts at line ${line} of ${PATH} with -->`);
    expect(problems).toContain(`Add the section 'Decision' to ${PATH}`);
  });

  test("checks only the sections that the gate lists", () => {
    const text = "## Decision\nDone.\n";

    expect(designReport(reading(text, { requirements: { sections: ["Decision"], traceable: false } }))).toEqual({
      filled: 1,
      problems: [],
      traced: 0,
    });
  });
});

describe("designReport traceability", () => {
  const traced = (body: string, criteria = ["AC-1", "AC-2"]): string[] =>
    designReport(reading(filled({ [ACCEPTANCE_CRITERIA_SECTION]: body }), { criteria })).problems;

  test("passes when the design lists exactly the ids of the contract, in any order and with any bullet", () => {
    expect(traced("* AC-2: second\n+ AC-1: first")).toEqual([]);
    expect(traced("- AC-1:\n- AC-2: second")).toEqual([]);
  });

  test("names every id missing from the design, and every id the contract lacks", () => {
    expect(traced("- AC-2: second\n- AC-9: invented\n- AC-8: also invented")).toEqual([
      `Add '- AC-1: <what must be true>' under 'Acceptance criteria' in ${PATH}; the contract has AC-1`,
      `Remove AC-9 from 'Acceptance criteria' in ${PATH}, or add it to the criteria of ${CONTRACT}; the contract lacks AC-9`,
      `Remove AC-8 from 'Acceptance criteria' in ${PATH}, or add it to the criteria of ${CONTRACT}; the contract lacks AC-8`,
    ]);
  });

  test("names an id that the design lists twice", () => {
    expect(traced("- AC-1: a\n- AC-1: b\n- AC-2: c")).toEqual([
      `Keep one line for AC-1 under 'Acceptance criteria' in ${PATH}; it appears more than once`,
    ]);
  });

  test("reads only top-level bullets with an id and a colon", () => {
    const body = [
      "Intro: not a bullet",
      "- AC-1: first",
      "  - detail: nested",
      "- see http://example.test",
      "- AC-2: second",
    ];

    expect(traced(body.join("\n"))).toEqual([]);
  });

  test("ignores ids in fenced code and in comments", () => {
    expect(traced("- AC-1: first\n```\n- AC-2: in code\n```\n<!-- - AC-2: in a comment -->")).toEqual([
      `Add '- AC-2: <what must be true>' under 'Acceptance criteria' in ${PATH}; the contract has AC-2`,
    ]);
  });

  test("reports the whole contract as missing when the design has no such section, with the section problem", () => {
    const text = filled().replace(/## Acceptance criteria\n[^#]*/, "");

    expect(designReport(reading(text)).problems).toEqual([
      `Add the section 'Acceptance criteria' to ${PATH}`,
      `Add '- AC-1: <what must be true>' under 'Acceptance criteria' in ${PATH}; the contract has AC-1`,
      `Add '- AC-2: <what must be true>' under 'Acceptance criteria' in ${PATH}; the contract has AC-2`,
    ]);
  });

  test("passes a design and a contract that both list no criteria", () => {
    expect(traced("None.", [])).toEqual([]);
  });

  test("is skipped when the gate is not traceable", () => {
    const text = filled({ [ACCEPTANCE_CRITERIA_SECTION]: "- AC-9: invented" });

    expect(
      designReport(reading(text, { requirements: { sections: DESIGN_SECTIONS, traceable: false } })).problems,
    ).toEqual([]);
  });
});

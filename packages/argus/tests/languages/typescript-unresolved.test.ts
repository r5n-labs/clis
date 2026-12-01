import { expect, test } from "bun:test";
import { createAnalysis } from "../../src/composition/analysis";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const LABEL_LIMIT = 120;
const NOTE_PREFIX = "Unresolved expression: ";
const LONG_NAME_PARTS = 40;
const SHORT_NAME_PARTS = 10;
const WIDE_SPACES = 300;
const WIDE_CHARACTERS = 55;

function memberChain(parts: number, separator = ""): string {
  return `external${Array.from({ length: parts }, (_, index) => `${separator}.member${index}`).join("")}`;
}

async function unresolved(source: string): Promise<string[]> {
  const f = fixture();
  f.write("unit.ts", source);
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const target = project.targets.find((entry) => entry.group === "methods" && entry.name === "run");
  if (!target) throw new Error("Missing run");
  const selection = project.analysis.context(project, "unit.ts").references?.select(target, { depth: 0 });
  return (selection?.unresolved ?? []).flatMap((entry) =>
    entry.expressions.map((note) => note.replace(NOTE_PREFIX, "")),
  );
}

test("short unresolved expressions are reported verbatim", async () => {
  expect(await unresolved('export function run() {\n  external.call("a", 1);\n  new Missing(2);\n}\n')).toEqual([
    'external.call("a", 1)',
    "external.call",
    "new Missing(2)",
  ]);
});

test("a multi-line unresolved call names its callee without quoting its arguments", async () => {
  const notes = await unresolved(
    "export function run() {\n  external.configure({\n    secret: 1,\n    nested: 2,\n  });\n  new Missing(\n    3,\n  );\n  external.empty(\n  );\n  external.tag`one\n  two`;\n}\n",
  );
  expect(notes).toEqual([
    "external.configure(…)",
    "external.configure",
    "new Missing(…)",
    "external.empty()",
    "external.empty",
    "external.tag`…`",
    "external.tag",
  ]);
});

test("a multi-line member chain is reported on one line", async () => {
  expect(await unresolved("export function run() {\n  external\n    .first\n    .second();\n}\n")).toEqual([
    "external.first.second()",
    "external.first.second",
    "external.first",
  ]);
});

test("a long unresolved expression keeps its start and end within the length limit", async () => {
  const notes = await unresolved(`export function run() {\n  ${memberChain(LONG_NAME_PARTS)};\n}\n`);
  expect(notes[0]).toStartWith("external.member0.member1");
  expect(notes[0]).toEndWith(`.member${LONG_NAME_PARTS - 1}`);
  expect(notes[0]).toContain("…");
  for (const note of notes) expect(note.length).toBeLessThanOrEqual(LABEL_LIMIT);
});

test("a widely spaced member chain is reported as if it were written on one line", async () => {
  const spaces = " ".repeat(WIDE_SPACES);
  for (const separator of [`\n${spaces}`, `${spaces}\n`])
    for (const parts of [SHORT_NAME_PARTS, LONG_NAME_PARTS]) {
      const chain = memberChain(parts);
      const [spaced] = await unresolved(`export function run() {\n  ${memberChain(parts, separator)};\n}\n`);
      const [flat] = await unresolved(`export function run() {\n  ${chain};\n}\n`);
      expect(spaced).toBe(flat);
      if (chain.length <= LABEL_LIMIT) expect(spaced).toBe(chain);
    }
});

test("a long callee and its elided arguments stay within the length limit", async () => {
  const [note] = await unresolved(`export function run() {\n  ${memberChain(LONG_NAME_PARTS)}(1);\n}\n`);
  expect(note).toStartWith("external.member0.member1");
  expect(note).toEndWith(`.member${LONG_NAME_PARTS - 1}(…)`);
  expect(note?.length).toBeLessThanOrEqual(LABEL_LIMIT);
});

test("a multi-line chain elides the arguments of every call in it", async () => {
  const notes = await unresolved(
    'export function run(input: unknown) {\n  external.get("/x", () => {\n    return input;\n  })\n    .tag`a\n    b`\n    .empty()[key(() => {\n      return input;\n    })].listen(\n    3000,\n  );\n}\n',
  );
  expect(notes).toEqual([
    "external.get(…).tag`…`.empty()[key(…)].listen(…)",
    "external.get(…).tag`…`.empty()[key(…)].listen",
    "external.get(…).tag`…`.empty()[key(…)]",
    "external.get(…).tag`…`.empty()",
    "external.get(…).tag`…`.empty",
    "external.get(…).tag`…`",
    "external.get(…).tag",
    "external.get(…)",
    "external.get",
    "key(…)",
  ]);
});

test("shortening an unresolved expression never splits a character or exceeds the length limit", async () => {
  const keys = [WIDE_CHARACTERS, LABEL_LIMIT].map((characters) => "😀".repeat(characters));
  for (const key of keys.flatMap((wide) => [wide, `a${wide}`])) {
    const notes = await unresolved(`export function run(input: unknown) {\n  external[input + "${key}"];\n}\n`);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.isWellFormed()).toBe(true);
    expect(notes[0]).toContain("😀…😀");
    expect(notes[0]?.length).toBeLessThanOrEqual(LABEL_LIMIT);
  }
});

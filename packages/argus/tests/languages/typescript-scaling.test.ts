import { expect, spyOn, test } from "bun:test";
import { Node } from "web-tree-sitter";
import { createAnalysis } from "../../src/composition/analysis";
import { SymbolResolver } from "../../src/languages/typescript/SymbolResolver";
import { TypeScriptAdapter } from "../../src/languages/typescript/TypeScriptAdapter";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const FUNCTIONS = 40;
const CALLS_PER_FUNCTION = 2;
const RESOLUTIONS_PER_FUNCTION = 10;
const PASSES = 2;
const SECOND_CALLEE_OFFSET = 7;
const GROWTH = 4;
const USES_PER_FUNCTION = 10;
const MEASURED_TEXTS_PER_FUNCTION = 4;

function interconnected(functions: number): string {
  return Array.from(
    { length: functions },
    (_, index) =>
      `/** Helper ${index}. */\nexport function h${index}(value: number): number {\n  const scaled = value * 2; // scaled\n  return h${(index + 1) % functions}(scaled) + h${(index + SECOND_CALLEE_OFFSET) % functions}(value) + missing${index}();\n}`,
  ).join("\n");
}

test("selections and callers resolve each call once per project instead of once per target", async () => {
  const f = fixture();
  const helpers = Array.from(
    { length: FUNCTIONS },
    (_, index) =>
      `export function h${index}(value: number): number {\n  return h${(index + 1) % FUNCTIONS}(value) + h${(index + SECOND_CALLEE_OFFSET) % FUNCTIONS}(value);\n}`,
  );
  f.write("chain.ts", helpers.join("\n"));
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const references = project.analysis.context(project, "chain.ts").references;
  const methods = project.targets.filter((target) => target.group === "methods" && target.path === "chain.ts");
  expect(methods).toHaveLength(FUNCTIONS);
  const resolve = SymbolResolver.prototype.resolve;
  let resolutions = 0;
  const perPass: number[] = [];
  SymbolResolver.prototype.resolve = function (...input: Parameters<typeof resolve>) {
    resolutions++;
    return resolve.apply(this, input);
  };
  try {
    for (let pass = 0; pass < PASSES; pass++) {
      for (const target of methods) {
        expect(references?.select(target, { depth: 0 })?.source).toContain(`function ${target.name}(`);
        expect(references?.usages?.(target)).toHaveLength(CALLS_PER_FUNCTION);
      }
      perPass.push(resolutions);
    }
  } finally {
    SymbolResolver.prototype.resolve = resolve;
  }
  expect(perPass[0]).toBeLessThanOrEqual(RESOLUTIONS_PER_FUNCTION * FUNCTIONS);
  expect(perPass[1]).toBe(perPass[0]);
});

test("a file is searched for node types once however many declarations it holds", async () => {
  const searches = async (functions: number) => {
    const search = spyOn(Node.prototype, "descendantsOfType");
    try {
      const file = await new TypeScriptAdapter([]).parse("chain.ts", interconnected(functions));
      expect(file.targets.filter((target) => target.group === "methods")).toHaveLength(functions);
      return search.mock.calls.length;
    } finally {
      search.mockRestore();
    }
  };
  const short = await searches(FUNCTIONS);
  expect(await searches(FUNCTIONS * GROWTH)).toBe(short);
});

test("interconnected declarations are resolved and measured once per file, not once per target", async () => {
  const f = fixture();
  f.write("chain.ts", interconnected(FUNCTIONS));
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const references = project.analysis.context(project, "chain.ts").references;
  const methods = project.targets.filter((target) => target.group === "methods" && target.path === "chain.ts");
  const uses = spyOn(SymbolResolver.prototype, "resolveUse");
  const measured = spyOn(JSON, "stringify");
  try {
    for (const target of methods) {
      const selection = references?.select(target, { depth: 0 });
      for (const other of methods) expect(selection?.source).toContain(`function ${other.name}(`);
      expect(selection?.unresolved?.flatMap((entry) => entry.expressions)).toHaveLength(FUNCTIONS);
    }
    expect(uses.mock.calls.length).toBeLessThanOrEqual(USES_PER_FUNCTION * FUNCTIONS);
    expect(measured.mock.calls.length).toBeLessThanOrEqual(MEASURED_TEXTS_PER_FUNCTION * FUNCTIONS);
    const resolved = uses.mock.calls.length;
    for (const target of methods) references?.select(target, { depth: 0 });
    expect(uses.mock.calls).toHaveLength(resolved);
  } finally {
    uses.mockRestore();
    measured.mockRestore();
  }
});

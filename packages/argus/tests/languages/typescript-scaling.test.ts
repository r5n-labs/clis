import { expect, test } from "bun:test";
import { createAnalysis } from "../../src/composition/analysis";
import { SymbolResolver } from "../../src/languages/typescript/SymbolResolver";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const FUNCTIONS = 40;
const CALLS_PER_FUNCTION = 2;
const RESOLUTIONS_PER_FUNCTION = 10;
const PASSES = 2;
const SECOND_CALLEE_OFFSET = 7;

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

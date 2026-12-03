import { expect, test } from "bun:test";
import { initRepository } from "@r5n/cli-core/testing";
import type { Node } from "web-tree-sitter";
import { createAnalysis } from "../../src/composition/analysis";
import { collectChanges } from "../../src/contexts/ChangeContextBuilder";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { TreeSitterParser } from "../../src/syntax/TreeSitterParser";
import { fixture } from "../helpers";

const UNCHANGED_FILES = 6;

test("a change scan parses each unchanged baseline file once and shares it with the working tree", async () => {
  const f = fixture("all");
  for (let index = 0; index < UNCHANGED_FILES; index++)
    f.write(`stable${index}.ts`, `export function stable${index}(): number {\n  return ${index};\n}\n`);
  f.write("changed.ts", "export function changed(): number {\n  return 1;\n}\n");
  initRepository(f.loaded.root, { commit: "base" });
  f.write("changed.ts", "export function changed(): number {\n  return 2;\n}\n");
  const read = TreeSitterParser.prototype.read;
  const reads: string[] = [];
  TreeSitterParser.prototype.read = function <T>(
    this: TreeSitterParser,
    path: string,
    source: string,
    extract: (root: Node) => T,
  ): T {
    reads.push(path);
    return read.call(this, path, source, extract) as T;
  };
  try {
    const project = await new ProjectScanner(createAnalysis()).scan(f.loaded, "HEAD");
    const changes = await collectChanges(f.loaded, project);
    expect(changes.map((change) => change.path)).toEqual(["changed.ts"]);
    const baseline = changes[0]?.changeContext?.before;
    expect(baseline?.files.get("stable0.ts")).toBe(project.files.get("stable0.ts"));
    expect(baseline?.files.get("changed.ts")?.source).toContain("return 1;");
    expect(project.files.get("changed.ts")?.source).toContain("return 2;");
  } finally {
    TreeSitterParser.prototype.read = read;
  }
  expect(reads.filter((path) => path.startsWith("stable"))).toHaveLength(UNCHANGED_FILES);
  expect(reads.filter((path) => path === "changed.ts")).toHaveLength(2);
});

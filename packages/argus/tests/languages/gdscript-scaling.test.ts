import { expect, test } from "bun:test";
import { Node } from "web-tree-sitter";
import { createAnalysis } from "../../src/composition/analysis";
import type { SourceTarget } from "../../src/domain/source-target";
import { GDScriptAdapter } from "../../src/languages/gdscript/GDScriptAdapter";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const COMMENT_RUN_LINES = 300;
const MEMBERS = 40;
const METHODS = 12;
const GROWTH = 4;
const SELECTION_PASSES = 4;
const NAVIGATION = ["parent", "previousSibling", "previousNamedSibling", "nextSibling", "nextNamedSibling"] as const;

async function counting<T>(install: (count: () => void) => () => void, work: () => Promise<T>) {
  let calls = 0;
  const restore = install(() => calls++);
  try {
    const result = await work();
    return { result, calls };
  } finally {
    restore();
  }
}

function navigation(count: () => void): () => void {
  const originals = NAVIGATION.map((name) => [name, Object.getOwnPropertyDescriptor(Node.prototype, name)] as const);
  for (const [name, descriptor] of originals) {
    const read = descriptor?.get;
    if (!read) throw new Error(`Missing ${name} accessor`);
    Object.defineProperty(Node.prototype, name, {
      ...descriptor,
      get() {
        count();
        return read.call(this);
      },
    });
  }
  return () => {
    for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(Node.prototype, name, descriptor);
  };
}

function serialisation(count: () => void): () => void {
  const original = JSON.stringify;
  JSON.stringify = ((...input: Parameters<typeof JSON.stringify>) => {
    count();
    return original(...input);
  }) as typeof JSON.stringify;
  return () => {
    JSON.stringify = original;
  };
}

function commentedScript(lines: number): string {
  const run = Array.from({ length: lines }, (_, index) => `# legacy ${index}`).join("\n");
  return `extends Node\nvar speed = 1 # pixels\n${run}\n@rpc("any_peer")\nfunc kept():\n\tpass\n`;
}

function memberScript(methods: number): string {
  const members = Array.from({ length: MEMBERS }, (_, index) => `var v${index} = ${index}`);
  const bodies = Array.from(
    { length: methods },
    (_, index) => `func m${index}():\n\tv${index % MEMBERS} = 1\n\tself.v${(index + 1) % MEMBERS} = 2\n`,
  );
  return `extends Node\n${members.join("\n")}\n${bodies.join("\n")}`;
}

test("a long comment run before a method is attributed without walking the run node by node", async () => {
  const parse = (lines: number) =>
    counting(navigation, () => new GDScriptAdapter().parse("legacy.gd", commentedScript(lines)));
  const short = await parse(COMMENT_RUN_LINES);
  const long = await parse(COMMENT_RUN_LINES * GROWTH);
  expect(long.calls).toBe(short.calls);
  const kept = long.result.targets.find((entry) => entry.group === "methods" && entry.name === "kept");
  expect(kept?.comments.split("\n")).toHaveLength(COMMENT_RUN_LINES * GROWTH);
  expect(kept?.comments).not.toContain("# pixels");
  expect(kept?.source).toStartWith('@rpc("any_peer")\nfunc kept():');
});

test("class members are checked for duplicates once per class rather than once per method", async () => {
  const parse = (methods: number) =>
    counting(serialisation, () => new GDScriptAdapter().parse("data.gd", memberScript(methods)));
  const short = await parse(METHODS);
  const long = await parse(METHODS * GROWTH);
  expect(long.calls - short.calls).toBeLessThan(MEMBERS);
  expect(long.result.targets.filter((entry) => entry.group === "methods")).toHaveLength(METHODS * GROWTH);
});

test("method selections and callers read a script's targets through one index per project", async () => {
  const f = fixture();
  const methods = Array.from({ length: METHODS * GROWTH }, (_, index) => index);
  f.write(
    "chain.gd",
    `extends Node\n${methods.map((index) => `func m${index}():\n\treturn m${(index + 1) % methods.length}()\n`).join("\n")}`,
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const file = project.files.get("chain.gd");
  if (!file) throw new Error("Missing chain.gd");
  let reads = 0;
  file.targets = new Proxy(file.targets, {
    get(targets, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) reads++;
      return Reflect.get(targets, property, receiver);
    },
  });
  const references = project.analysis.context(project, "chain.gd").references;
  const selected: SourceTarget[] = file.targets.filter((entry) => entry.group === "methods");
  reads = 0;
  for (const target of selected) {
    expect(references?.select(target, { depth: 0 })?.source).toContain(`func ${target.name}():`);
    expect(references?.usages?.(target).map((caller) => caller.name)).toHaveLength(1);
  }
  expect(reads).toBeLessThanOrEqual(SELECTION_PASSES * file.targets.length);
});

import { expect, test } from "bun:test";
import { Node } from "web-tree-sitter";
import { createAnalysis } from "../../src/composition/analysis";
import type { SourceTarget } from "../../src/domain/source-target";
import { GDScriptAdapter } from "../../src/languages/gdscript/GDScriptAdapter";
import { ReferenceResolver } from "../../src/languages/gdscript/ReferenceResolver";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const COMMENT_RUN_LINES = 300;
const MEMBERS = 40;
const METHODS = 12;
const GROWTH = 4;
const SELECTION_PASSES = 4;
const RESOLUTIONS_PER_METHOD = 24;
const CALLERS = 4;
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

function resolutions(count: () => void): () => void {
  const original = ReferenceResolver.prototype.resolve;
  ReferenceResolver.prototype.resolve = function (...input: Parameters<typeof original>) {
    count();
    return original.apply(this, input);
  };
  return () => {
    ReferenceResolver.prototype.resolve = original;
  };
}

function interconnected(methods: number): string {
  return Array.from(
    { length: methods },
    (_, index) =>
      `func m${index}(value):\n\tvar scaled = value * rate\n\treturn m${(index + 1) % methods}(scaled) + self.m${(index + 2) % methods}(value) + missing${index % MEMBERS}.call(value)\n`,
  ).join("\n");
}

async function scan(files: Record<string, string>) {
  const f = fixture();
  for (const [path, source] of Object.entries(files)) f.write(path, source);
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const select = (path: string, name: string, depth: number) => {
    const target = project.targets.find(
      (entry) => entry.group === "methods" && entry.path === path && entry.name === name,
    );
    if (!target) throw new Error(`Missing ${path}:${name}`);
    const selection = project.analysis.context(project, path).references?.select(target, { depth });
    if (!selection) throw new Error(`No selection for ${path}:${name}`);
    return selection;
  };
  return { project, select };
}

function searches(count: () => void): () => void {
  const original = Node.prototype.descendantsOfType;
  Node.prototype.descendantsOfType = function (...input: Parameters<typeof original>) {
    count();
    return original.apply(this, input);
  };
  return () => {
    Node.prototype.descendantsOfType = original;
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

test("a script is searched for node types once however many methods and members it holds", async () => {
  const parse = (methods: number) =>
    counting(searches, () => new GDScriptAdapter().parse("data.gd", memberScript(methods)));
  const short = await parse(METHODS);
  const long = await parse(METHODS * GROWTH);
  expect(long.calls).toBe(short.calls);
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

test("interconnected methods resolve their operations once per project, not once per target", async () => {
  const total = METHODS * GROWTH;
  const { select } = await scan({ "chain.gd": `extends Node\nvar rate = 1\n${interconnected(total)}` });
  const { calls } = await counting(resolutions, async () => {
    for (let index = 0; index < total; index++) {
      const { source } = select("chain.gd", `m${index}`, 1);
      for (let other = 0; other < total; other++) expect(source).toContain(`func m${other}(value):`);
    }
  });
  expect(calls).toBeLessThanOrEqual(RESOLUTIONS_PER_METHOD * total);
});

test("a related class is measured once per project however many methods its callers reach", async () => {
  const measure = async (methods: number) => {
    const callers = Array.from({ length: CALLERS }, (_, index) => `caller${index}.gd`);
    const { select } = await scan({
      "service.gd": `class_name Service\nextends Node\nvar rate = 1\n${interconnected(methods)}`,
      ...Object.fromEntries(
        callers.map((path) => [path, "extends Node\nfunc run(value):\n\treturn Service.new().m0(value)\n"]),
      ),
    });
    const [first, ...others] = callers;
    const expected = select(first ?? "", "run", 1).related.get("service.gd");
    for (let index = 0; index < methods; index++) expect(expected).toContain(`func m${index}(value):`);
    const { calls } = await counting(serialisation, async () => {
      for (const path of others) expect(select(path, "run", 1).related.get("service.gd")).toBe(expected);
    });
    return calls;
  };
  const diagnostics = (METHODS * GROWTH - METHODS) * CALLERS;
  expect((await measure(METHODS * GROWTH)) - (await measure(METHODS))).toBeLessThanOrEqual(diagnostics);
});

test("a method reached at the same depth from different scripts keeps each script's own reference depth", async () => {
  const files = {
    "base.gd": "class_name Base\nextends Node\nvar helper: Helper\nfunc near(value: Middle):\n\treturn value.work(1)\n",
    "middle.gd": "class_name Middle\nextends Base\nfunc work(value):\n\treturn helper.run(value)\n",
    "helper.gd": "class_name Helper\nextends Node\nfunc run(value):\n\treturn value\n",
    "far.gd": "extends Node\nfunc far(value: Middle):\n\treturn value.work(1)\n",
  };
  const fresh = async (path: string, name: string) => (await scan(files)).select(path, name, 1);
  const near = await fresh("base.gd", "near");
  const far = await fresh("far.gd", "far");
  expect(near.related.get("helper.gd")).toContain("class_name Helper");
  expect(far.related.has("helper.gd")).toBe(false);
  for (const order of [
    ["near", "far", "near"],
    ["far", "near", "far"],
  ]) {
    const { select } = await scan(files);
    for (const name of order)
      expect(select(name === "near" ? "base.gd" : "far.gd", name, 1)).toEqual(name === "near" ? near : far);
  }
});

test("a replay abandoned part-way leaves no trace on the resolution that replaces it", async () => {
  const files = {
    "root.gd":
      "class_name Root\nextends Node\nvar service = Maker.new().make()\nfunc direct(caller: Caller):\n\tcaller.go(1)\nfunc lowered(other: Other, caller: Caller):\n\tother.lower()\n\tcaller.go(1)\n",
    "outer.gd": "class_name Outer\nextends Root\nvar late: Late\nfunc lower():\n\tpass\n",
    "inner.gd": "class_name Inner\nextends Outer\nvar early: Early\nfunc make():\n\treturn 1\n",
    "caller.gd":
      "class_name Caller\nextends Inner\nfunc go(early):\n\tself.early.run()\n\tservice.use()\n\tself.late.run()\n",
    "maker.gd": "class_name Maker\nextends Inner\nfunc _init():\n\tpass\n",
    "other.gd": "class_name Other\nextends Outer\n",
    "early.gd": "class_name Early\nextends Node\nfunc run():\n\tpass\n",
    "late.gd": "class_name Late\nextends Node\nfunc run():\n\tpass\n",
  };
  const fresh = (await scan(files)).select("root.gd", "lowered", 1);
  expect(fresh.related.has("late.gd")).toBe(true);
  expect(fresh.related.has("early.gd")).toBe(false);
  const { select } = await scan(files);
  select("root.gd", "direct", 1);
  const replayed = select("root.gd", "lowered", 1);
  expect([...replayed.related]).toEqual([...fresh.related]);
  expect(replayed.unresolved).toEqual(fresh.unresolved);
});

import { expect, test } from "bun:test";
import { createAnalysis } from "../../src/composition/analysis";
import { GDScriptAdapter } from "../../src/languages/gdscript/GDScriptAdapter";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

test.each([
  ['&"ui.title"', "ui.title"],
  ['"""ui.title"""', "ui.title"],
  ["'''ui.title'''", "ui.title"],
  ['"Hello\\nworld"', "Hello\nworld"],
  ['"ui.\\u0074itle"', "ui.title"],
  ['"\\U01F600"', "😀"],
  ['"\\uD83D\\uDE00"', "😀"],
  ['"\\a\\b\\f\\r\\t\\v"', "\x07\b\f\r\t\v"],
  ['"\\"\\\'\\\\"', "\"'\\"],
  ['"ui.\\\ntitle"', "ui.title"],
  ['"ui.\\\r\ntitle"', "ui.title"],
  ['"""Hello\nworld"""', "Hello\nworld"],
  ['r"ui.\\ntitle"', "ui.\\ntitle"],
  ['r"""ui.\\ntitle"""', "ui.\\ntitle"],
  ['r"quote\\""', 'quote\\"'],
])("decodes GDScript literal %s without changing the evaluated source", async (literal, expected) => {
  const source = `func label():\n    return tr(${literal})\n`;
  const file = await new GDScriptAdapter().parse("example.gd", source);
  const target = file.targets.find((entry) => entry.group === "methods");
  expect(target?.strings).toEqual([expected]);
  expect(target?.source).toBe(source.trimEnd());
});

test.each(['"\\q"', '"\\U110000"'])(
  "rejects unsupported escapes instead of inventing literal evidence: %s",
  async (literal) => {
    await expect(new GDScriptAdapter().parse("example.gd", `func label():\n    return ${literal}\n`)).rejects.toThrow();
  },
);

test("extracts syntax, nested owners, static methods and comments without treating strings or lambdas as methods", async () => {
  const source = `class_name Example
extends Node
var text = "func fake(): pass"
## Computes a value.
static func value(
    input: int,
) -> int:
    var callback = func(): return input
    return callback.call()

class Inner:
    func test_inner() -> void:
        assert(true)
`;
  const file = await new GDScriptAdapter().parse("example.gd", source);
  const methods = file.targets.filter((target) => target.group === "methods");
  expect(methods.map((method) => `${method.owner}.${method.name}`)).toEqual([
    "Example.value",
    "Example.Inner.test_inner",
  ]);
  expect(methods[0]?.comments).toContain("Computes a value");
  expect(methods[0]?.source).toStartWith("static func value(");
  expect(methods[1]?.source).toStartWith("    func test_inner");
  expect(file.targets.filter((target) => target.group === "tests")).toHaveLength(1);
});

test("rejects GDScript syntax errors during parsing", async () => {
  await expect(new GDScriptAdapter().parse("broken.gd", "func broken(\n")).rejects.toThrow("syntax not understood");
});

test("constructors are methods, including nested constructors", async () => {
  const file = await new GDScriptAdapter().parse(
    "example.gd",
    "extends Node\nfunc _init():\n    pass\nclass Inner:\n    func _init(value):\n        print(value)\n",
  );
  expect(
    file.targets.filter((target) => target.group === "methods").map((target) => `${target.owner}.${target.name}`),
  ).toEqual(["example._init", "example.Inner._init"]);
  expect(file.targets.find((target) => target.group === "methods")?.declarations).toEqual(["extends Node"]);
});

test("nested classes retain their header without treating outer instance fields as their own", async () => {
  const file = await new GDScriptAdapter().parse(
    "example.gd",
    "class_name Outer\nextends Node\nvar outer_state = 1\nclass Inner extends RefCounted:\n    var inner_state = 2\n    func value():\n        return inner_state\n",
  );
  const inner = file.targets.find((target) => target.group === "classes" && target.owner === "Outer.Inner");
  expect(inner?.source).toStartWith("class Inner extends RefCounted:");
  const method = file.targets.find((target) => target.group === "methods");
  expect(method?.declarations.join("\n")).toContain("extends RefCounted");
  expect(method?.declarations.join("\n")).not.toContain("outer_state");
});

test("a predecessor's inline comment does not document the next method", async () => {
  const file = await new GDScriptAdapter().parse(
    "mover.gd",
    "var speed = 10 # PIXELS_PER_SECOND\nfunc move():\n\tpass\n\nvar limit = 3 # LIMIT_NOTE\nvar other = 4\n",
  );
  expect(file.targets.find((entry) => entry.name === "move")?.comments).toBe("");
  const declarations = file.targets.find((entry) => entry.group === "classes")?.declarations;
  expect(declarations).toContain("var other = 4");
});

test("member annotations stay with the documented member they annotate", async () => {
  const file = await new GDScriptAdapter().parse(
    "sync.gd",
    '@tool\nextends Node\n## SYNC_DOC\n@rpc("any_peer")\nfunc sync_state():\n\tpass\n\n## RANGE_DOC\n@export_range(0, 10)\nvar strength = 1\n\n## INNER_DOC\n@warning_ignore("unused")\nclass Inner:\n\tvar value = 1\n',
  );
  const method = file.targets.find((entry) => entry.name === "sync_state");
  expect(method?.comments).toBe("## SYNC_DOC");
  expect(method?.source).toBe('@rpc("any_peer")\nfunc sync_state():\n\tpass');
  expect(method?.line).toBe(4);
  const owner = file.targets.find((entry) => entry.group === "classes" && entry.name === "sync");
  expect(owner?.declarations).toContain("## RANGE_DOC\n@export_range(0, 10)\nvar strength = 1");
  expect(owner?.declarations).toContain("@tool");
  expect(owner?.declarations).not.toContain('@rpc("any_peer")');
  const inner = file.targets.find((entry) => entry.group === "classes" && entry.name === "sync.Inner");
  expect(inner?.documentation).toBe("## INNER_DOC");
  expect(inner?.source.startsWith('@warning_ignore("unused")\nclass Inner:')).toBe(true);
});

test("unsupported GDScript literals name the file and line", async () => {
  await expect(new GDScriptAdapter().parse("labels.gd", 'func label():\n\treturn "\\q"\n')).rejects.toThrow(
    "labels.gd:2",
  );
});

test("local GDScript contracts stay within the context allowance and keep the target with its direct calls", async () => {
  const f = fixture();
  const helpers = Array.from(
    { length: 6 },
    (_, index) => `func step${index}():\n\treturn step${index + 1}() # ${"x".repeat(200)}\n`,
  ).join("\n");
  f.write("chain.gd", `extends Node\nfunc start():\n\treturn step0()\n\n${helpers}\nfunc step6():\n\treturn 0\n`);
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const target = project.targets.find((entry) => entry.group === "methods" && entry.name === "start");
  if (!target) throw new Error("Missing start target");
  const selection = project.analysis
    .context(project, "chain.gd")
    .references?.select(target, { depth: 0, sourceBytes: 900 });
  expect(selection?.source).toContain("func start()");
  expect(selection?.source).toContain("func step0()");
  expect(selection?.source).not.toContain("func step5()");
  expect(JSON.stringify(selection?.unresolved)).toContain("Omitted by context allowance: chain.gd:chain.step5");
});

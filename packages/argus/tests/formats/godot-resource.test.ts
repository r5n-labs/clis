import { beforeAll, expect, spyOn, test } from "bun:test";
import { Node } from "web-tree-sitter";
import { createAnalysis } from "../../src/composition/analysis";
import { parseQuestion } from "../../src/config/validation";
import { ContextBuilder } from "../../src/contexts/ContextBuilder";
import { GodotResourceAdapter } from "../../src/formats/godot-resource/GodotResourceAdapter";
import {
  attribute,
  loadResourceParser,
  parseResource,
  resourceSections,
} from "../../src/formats/godot-resource/parser";
import { attachedScript, autoloads } from "../../src/frameworks/godot/project-links";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { TreeSitterParser } from "../../src/syntax/TreeSitterParser";
import { fixture } from "../helpers";

const SCENE_NODES = 10;
const GROWTH = 4;

beforeAll(loadResourceParser);

test("resource grammar preserves StringName values in audio buses and nested collections", () => {
  const source =
    '[gd_resource type="AudioBusLayout" format=3]\n\n[resource]\nbus/1/name = &"Music"\nbus/1/send = &"Master"\nbus/1/mute = false\nlabels = [&"ui.\\u0074itle", {&"key": &"value"}]\n';
  const resource = parseResource("default_bus_layout.tres", source)[1];
  expect(resource?.properties.get("bus/1/name")).toEqual({ text: '&"Music"', string: "Music", reference: undefined });
  expect(resource?.strings).toEqual(["Music", "Master", "ui.title", "key", "value"]);
  expect(resource?.body).toContain('bus/1/name = &"Music"');
});

test("StringName literals contribute exact resource usage evidence", async () => {
  const f = fixture();
  f.write("data.tres", '[gd_resource format=3]\n[resource]\nname = &"ui.title"\n');
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const usages = project.analysis.literalUsages(project, "ui.title");
  expect(usages).toHaveLength(1);
  expect(usages[0]?.evidence().source).toContain('&"ui.title"');
});

test("typed resource arrays and dictionaries accept trailing commas without losing dependencies", () => {
  const source =
    '[resource]\nitems = Array[ExtResource("type")]([ExtResource("first"), ExtResource("second"),])\nlabels = {&"key": "value",}\n';
  const resource = parseResource("catalog.tres", source)[0];
  expect(resource?.references).toEqual([
    { kind: "ext_resource", id: "type" },
    { kind: "ext_resource", id: "first" },
    { kind: "ext_resource", id: "second" },
  ]);
  expect(resource?.strings).toContain("value");
  expect(resource?.body).toContain('ExtResource("second"),]');
});

test("project setting feature overrides accept dotted property paths", () => {
  const source = '[rendering]\nrendering_device/driver.windows="d3d12"\n[autoload]\nApp="*res://app.gd"\n';
  expect(parseResource("project.godot", source)[0]?.properties.get("rendering_device/driver.windows")?.string).toBe(
    "d3d12",
  );
  expect(autoloads(source)).toEqual({ App: "res://app.gd" });
});

test("resource grammar rejects incomplete StringNames and missing collection values", () => {
  for (const value of ["&", '&"unterminated', "[,]", "{,}", '["first",, "second"]']) {
    expect(() => parseResource("broken.tres", `[resource]\nvalue = ${value}\n`)).toThrow("broken.tres");
  }
});

test("resource grammar handles multiline values and headers without interpreting strings or comments as sections", () => {
  const source =
    '[gd_scene format=3]\n; [node name="Fake"]\n[node\n name="Real\\"Node"\n type="Label"]\ntext = "Hello\n[node name=NotASection]\nWorld"\nvalues = Array[String](["one", "two"])\n';
  const sections = parseResource("scene.tscn", source);
  expect(sections.map((section) => section.kind)).toEqual(["gd_scene", "node"]);
  const node = sections[1];
  if (!node) throw new Error("Missing node");
  expect(attribute(node, "name")).toBe('Real"Node');
  expect(node.strings).toEqual(["Hello\n[node name=NotASection]\nWorld", "one", "two"]);
  expect(node.body).toContain('Array[String](["one", "two"])');
});

test("scene wiring resolves parsed resource calls regardless of attribute order or spacing", async () => {
  const f = fixture();
  f.write("root.gd", "extends Node\nfunc value():\n    return 1\n");
  f.write(
    "scene.tscn",
    '[gd_scene format=3]\n[ext_resource id="script" path="res://root.gd" type="Script"]\n[node name="Root" type="Node"]\nscript = ExtResource( ; a dependency\n "script" )\ntext = "ui.title"\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  expect(attachedScript(project, "scene.tscn")).toBe("root.gd");
  const usages = project.analysis.literalUsages(project, "ui.title");
  expect(usages).toHaveLength(1);
  expect(usages[0]?.evidence().related[0]?.path).toBe("root.gd");
});

test("translation usages use decoded values and ignore resource-looking comments and substrings", async () => {
  const f = fixture();
  f.write(
    "data.tres",
    '[gd_resource format=3]\n[sub_resource type="Resource" id="effect"]\nname = "ui.\\u0074itle"\n[sub_resource type="Resource" id="owner"]\nchild = SubResource( "effect" )\n[resource]\n; text = "ui.title"\ntext = "prefix ui.title suffix"\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const usages = project.analysis.literalUsages(project, "ui.title");
  expect(usages).toHaveLength(1);
  const evidence = usages[0]?.evidence();
  expect(evidence?.source).toContain('id="owner"');
  expect(evidence?.source).not.toContain("prefix ui.title suffix");
  expect(evidence?.strings.has("ui.title")).toBe(true);
});

test("autoloads use parsed properties and ignore strings containing fake assignments", () => {
  expect(
    autoloads(
      '[autoload]\nApp = "*res://app.gd"\n; Fake="*res://fake.gd"\n[application]\nconfig/description="[autoload]\nOther=not_an_assignment"\n',
    ),
  ).toEqual({ App: "res://app.gd" });
});

test("malformed resources fail instead of supplying a partial dependency graph", async () => {
  await expect(
    new GodotResourceAdapter().parse("broken.tres", "[gd_resource format=3]\n[resource]\nvalue = ["),
  ).rejects.toThrow("broken.tres");
});

test.each([
  ['"\\$\\[\\a\\v\\?"', "$[av?"],
  ['"tab\\there\\nline"', "tab\there\nline"],
  ['"\\u0041\\U01F600"', "A😀"],
])("resource strings decode escapes as Godot's VariantParser does: %s", (literal, expected) => {
  expect(parseResource("escapes.tres", `[resource]\nvalue = ${literal}\n`)[0]?.properties.get("value")?.string).toBe(
    expected,
  );
});

test.each(['"\\U110000"', '"\\u12"'])("malformed resource escapes name the file and line: %s", (literal) => {
  expect(() => parseResource("strings.tres", `[resource]\nok = 1\nvalue = ${literal}\n`)).toThrow("strings.tres:3");
});

test("referenced resources respect the context allowance and missing targets are reported", async () => {
  const f = fixture();
  f.write("small.tres", '[gd_resource format=3]\n[resource]\nname = "small"\n');
  f.write("big.tres", `[gd_resource format=3]\n[resource]\ndata = "${"x".repeat(70_000)}"\n`);
  f.write(
    "scene.tscn",
    '[gd_scene format=3]\n[ext_resource path="res://big.tres" type="Resource" id="1"]\n[ext_resource path="res://small.tres" type="Resource" id="2"]\n[ext_resource path="res://addons/excluded.tres" type="Resource" id="3"]\n[node name="Root" type="Node"]\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const target = project.targets.find((entry) => entry.path === "scene.tscn");
  if (!target) throw new Error("Missing scene target");
  const selection = project.analysis.context(project, "scene.tscn").references?.select(target, { depth: 1 });
  expect([...(selection?.related.keys() ?? [])]).toEqual(["small.tres"]);
  expect(selection?.unresolved).toEqual([
    {
      path: "scene.tscn",
      expressions: [
        "Omitted by context allowance: big.tres",
        "Not in the reviewed project: res://addons/excluded.tres",
      ],
    },
  ]);
});

test("an oversized referenced scene is narrowed to its wiring and the selection states its scope", async () => {
  const f = fixture();
  f.write("hero.gd", "extends Node\n");
  f.write(
    "big.tscn",
    `[gd_scene format=3]\n[ext_resource type="Script" path="res://hero.gd" id="1"]\n[sub_resource type="ArrayMesh" id="mesh"]\ndata = "${"x".repeat(70_000)}"\n[node name="Hero" type="Node"]\nscript = ExtResource("1")\n[connection signal="ready" from="." to="." method="start"]\n`,
  );
  f.write(
    "level.tscn",
    '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://big.tscn" id="1"]\n[node name="Level" type="Node"]\n[node name="Hero" parent="." instance=ExtResource("1")]\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const target = project.targets.find((entry) => entry.path === "level.tscn");
  if (!target) throw new Error("Missing level target");
  const selection = project.analysis.context(project, "level.tscn").references?.select(target, { depth: 1 });
  const wiring = selection?.related.get("big.tscn") ?? "";
  expect(wiring).toStartWith("Scene wiring only");
  expect(wiring).toContain('[node name="Hero" type="Node"]');
  expect(wiring).toContain('[connection signal="ready"');
  expect(wiring).not.toContain("xxxx");
  expect(selection?.unresolved).toEqual([
    { path: "level.tscn", expressions: ["Narrowed to scene wiring by context allowance: big.tscn"] },
  ]);
  expect(selection?.scope).toStartWith("Godot resource references:");
});

test("a resource question with the default class context states that referenced files are omitted", async () => {
  const f = fixture();
  f.write("theme.tres", '[gd_resource format=3]\n[resource]\ntitle = "Menu"\n');
  f.write(
    "menu.tscn",
    '[gd_scene format=3]\n[ext_resource type="Resource" path="res://theme.tres" id="1"]\n[node name="Menu" type="Label"]\ntheme = ExtResource("1")\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const menu = project.targets.find((entry) => entry.path === "menu.tscn");
  if (!menu) throw new Error("Missing menu target");
  const question = parseQuestion({
    id: "menu",
    type: "choice",
    instructions: "Check",
    criteria: { yes: "a", no: "b" },
  });
  const context = new ContextBuilder(project).build(menu, question);
  expect(question.context).toBe("class");
  expect(context.related).toEqual([]);
  expect(context.referenceScope).toStartWith("Godot resource contract review: the complete resource only.");
  expect(context.referenceScope).toContain("deliberately omitted");
  expect(context.referenceScope).not.toContain("attached whole");
  const expanded = new ContextBuilder(project).build(menu, { ...question, context: "references" });
  expect(expanded.related.map((entry) => entry.path)).toEqual(["theme.tres"]);
  expect(expanded.referenceScope).toStartWith("Godot resource references:");
});

test("an empty referenced file fits the allowance and is attached without an omission note", async () => {
  const f = fixture();
  f.write("empty.gd", "");
  f.write(
    "menu.tscn",
    '[gd_scene format=3]\n[ext_resource type="Script" path="res://empty.gd" id="1"]\n[node name="Menu" type="Node"]\nscript = ExtResource("1")\n',
  );
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const menu = project.targets.find((entry) => entry.path === "menu.tscn");
  if (!menu) throw new Error("Missing menu target");
  const selection = project.analysis.context(project, "menu.tscn").references?.select(menu, { depth: 1 });
  expect([...(selection?.related ?? [])]).toEqual([["empty.gd", ""]]);
  expect(selection?.unresolved).toBeUndefined();
});

test("each resource and scene is parsed once per scan and reused by later evidence", async () => {
  const f = fixture();
  f.write("theme.tres", '[gd_resource format=3]\n[resource]\ntitle = &"ui.title"\n');
  f.write(
    "menu.tscn",
    '[gd_scene format=3]\n[ext_resource type="Resource" path="res://theme.tres" id="1"]\n[node name="Menu" type="Label"]\ntext = "ui.title"\n',
  );
  const read = TreeSitterParser.prototype.read;
  let reads = 0;
  TreeSitterParser.prototype.read = function (this: TreeSitterParser, ...input: Parameters<typeof read>) {
    reads++;
    return read.apply(this, input);
  } as typeof read;
  try {
    const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
    expect(reads).toBe(2);
    const usages = project.analysis.literalUsages(project, "ui.title");
    expect(usages.map((usage) => usage.evidence().source).join("\n")).toContain('text = "ui.title"');
    const menu = project.targets.find((entry) => entry.path === "menu.tscn");
    if (!menu) throw new Error("Missing menu target");
    expect(
      project.analysis.context(project, "menu.tscn").references?.select(menu, { depth: 1 })?.related.get("theme.tres"),
    ).toContain("ui.title");
    expect(reads).toBe(2);
  } finally {
    TreeSitterParser.prototype.read = read;
  }
});

test("a scene is searched for strings and references once however many properties it holds", async () => {
  const searches = async (nodes: number) => {
    const sections = Array.from(
      { length: nodes },
      (_, index) =>
        `[node name="N${index}" type="Label" parent="."]\ntext = "label ${index}"\nstyle = SubResource("s${index}")\n`,
    );
    const search = spyOn(Node.prototype, "descendantsOfType");
    try {
      const file = await new GodotResourceAdapter().parse("scene.tscn", `[gd_scene format=3]\n${sections.join("\n")}`);
      expect(resourceSections(file).flatMap((section) => section.strings)).toContain(`label ${nodes - 1}`);
      expect(resourceSections(file).flatMap((section) => section.references)).toHaveLength(nodes);
      return search.mock.calls.length;
    } finally {
      search.mockRestore();
    }
  };
  expect(await searches(SCENE_NODES * GROWTH)).toBe(await searches(SCENE_NODES));
});

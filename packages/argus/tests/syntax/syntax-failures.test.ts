import { expect, test } from "bun:test";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

test.each([
  ["broken.ts", "export const = ;", "TypeScript syntax not understood: broken.ts:1:8"],
  ["broken.gd", 'extends Node\nfunc a():\n\treturn "\\q"\n', "Unsupported GDScript string literal: broken.gd:3:9"],
  [
    "broken.tres",
    '[gd_resource format=3]\n[resource]\ntitle = "\\U110000"\n',
    "Malformed Godot string escape \\U110000: broken.tres:3:9",
  ],
  [
    "garbage.po",
    'msgid "a"\nmsgstr "b"\n  trailing_garbage\n',
    "Unsupported or invalid gettext syntax: garbage.po:3:3",
  ],
  [
    "duplicate.po",
    'msgid "a"\nmsgstr "b"\n\nmsgid "a"\nmsgstr "c"\n',
    "Unsupported or invalid gettext syntax: duplicate.po:4",
  ],
])("check --json reports %s as syntax that was not understood", async (path, source, message) => {
  const f = fixture();
  writeJson(f.loaded.path, f.loaded.config);
  f.write(path, source);
  const result = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "SyntaxNotUnderstood", message });
});

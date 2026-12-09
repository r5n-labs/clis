import { expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { initRepository } from "@r5n/cli-core/testing";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

const USING_IDENTIFIER =
  "export const f = (m: Map<string, number>) => [...m.entries()].map(([entry, using]) => ({ entry, using }));\n";
const VALID_SOURCE = "func value():\n    return 1\n";

type Skipped = { path: string; reason: string };

const UNPARSEABLE: [string, string, string][] = [
  ["using.ts", USING_IDENTIFIER, "TypeScript syntax not understood: using.ts:1:"],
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
];

function project(path: string, source: string) {
  const f = fixture();
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  writeJson(f.loaded.path, f.loaded.config);
  f.write("valid.gd", VALID_SOURCE);
  f.write(path, source);
  return f;
}

test.each(UNPARSEABLE)(
  "run --dry-run skips %s, names the position and plans every other file",
  async (path, source, reason) => {
    const f = project(path, source);
    const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
    expect(result.code).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document.skipped).toEqual([{ path, reason: expect.stringContaining(reason) }]);
    expect(document.summary.files).toBe(1);
    expect(document.results.map((item: { path: string }) => item.path)).toEqual(["valid.gd"]);
    const text = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path]);
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("Skipped 1 file that Argus cannot parse");
    expect(text.stdout).toContain(`${path}: ${reason}`);
  },
);

test("run and report create list a skipped file without failing", async () => {
  const f = project("using.ts", USING_IDENTIFIER);
  await f.evaluate();
  const run = await cli(f.loaded.root, ["run", "--config", f.loaded.path, "--json"]);
  expect(run.code).toBe(0);
  expect((JSON.parse(run.stdout).skipped as Skipped[]).map((entry) => entry.path)).toEqual(["using.ts"]);
  const text = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(text.stdout).toContain("using.ts: TypeScript syntax not understood");
  const created = await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path, "--json"]);
  expect(created.code).toBe(0);
  expect((JSON.parse(created.stdout).skipped as Skipped[]).map((entry) => entry.path)).toEqual(["using.ts"]);
  const summary = await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path]);
  expect(summary.stdout).toContain("Skipped 1 file that Argus cannot parse");
});

test("several skipped files are sorted by path and do not change the exit code", async () => {
  const f = project("z.ts", USING_IDENTIFIER);
  f.write("a.po", 'msgid "a"\nmsgstr "b"\n  trailing_garbage\n');
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(0);
  expect((JSON.parse(result.stdout).skipped as Skipped[]).map((entry) => entry.path)).toEqual(["a.po", "z.ts"]);
  const text = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path]);
  expect(text.stdout).toContain("Skipped 2 files that Argus cannot parse");
});

test("a skipped file changed since --base yields no change target and is not taken for a deletion", async () => {
  const f = fixture("all");
  writeJson(f.loaded.path, f.loaded.config);
  f.write("valid.gd", VALID_SOURCE);
  f.write("using.ts", "export const f = (m: Map<string, number>) => [...m.keys()];\n");
  initRepository(f.loaded.root, { commit: "fixture" });
  f.write("using.ts", USING_IDENTIFIER);
  f.write("valid.gd", "func value():\n    return 2\n");
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(result.code).toBe(0);
  const document = JSON.parse(result.stdout);
  expect((document.skipped as Skipped[]).map((entry) => entry.path)).toEqual(["using.ts"]);
  const changes = document.results.filter((item: { group: string }) => item.group === "changes");
  expect(changes.map((item: { path: string }) => item.path)).toEqual(["valid.gd"]);
  expect(existsSync(join(f.loaded.stateDir, "cache"))).toBe(false);
});

import { expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../../src/config/loader";
import { cli, fixture } from "../helpers";

const INVALID_CONFIG_ARGS = [["--config"], ["--config", ""], ["--config", "  "], ["--no-config"]];

test.each([[["run", "--dry-run"]], [["run"]], [["report", "verify", "absent.json"]]])(
  "%j rejects explicit invalid config before side effects",
  async (args) => {
    const f = fixture();
    f.write("value.gd", "func value():\n    return 1\n");
    expect((await cli(f.loaded.root, ["init"])).code).toBe(0);
    const state = join(f.loaded.root, ".argus");
    const path = join(state, "config.json");
    const original = readFileSync(path, "utf8");
    for (const invalid of INVALID_CONFIG_ARGS) {
      const result = await cli(f.loaded.root, [...args, ...invalid, "--json"]);
      expect(result.code).toBe(2);
      expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError", message: "--config needs a value" });
      expect(readFileSync(path, "utf8")).toBe(original);
      expect(existsSync(join(state, "cache"))).toBe(false);
      expect(existsSync(join(state, "reports"))).toBe(false);
    }
    expect((await cli(f.loaded.root, ["run", "--dry-run", "--json"])).code).toBe(0);
    expect((await cli(f.loaded.root, ["run", "--dry-run", "--config", path, "--json"])).code).toBe(0);
  },
);

test.each([
  [["run", "--dry-run", "../other"], "../other"],
  [["run", "limit", "1"], "limit"],
  [["run", "--", "../other"], "../other"],
  [["init", "../other"], "../other"],
  [["report", "verify", "verdicts.json", "../verdict.json"], "../verdict.json"],
  [["config", "set", "maxQuestions", "4", "extra"], "extra"],
  [["config", "question", "methods", "naming-accuracy", "extra"], "extra"],
  [["report", "list", "extra"], "extra"],
  [["report", "show", "first", "second"], "second"],
  [["report", "export", "--html", "first.html", "second.html"], "second.html"],
  [["report", "export", "1", "2"], "2"],
])("rejects unsupported positional arguments: %j", async (args, surplus) => {
  const f = fixture();
  const result = await cli(f.loaded.root, args);
  expect(result.code).toBe(2);
  expect(result.stderr).toContain(`Unexpected argument: ${surplus}`);
  expect(existsSync(join(f.loaded.root, ".argus"))).toBe(false);
});

test.each([
  [["run", "--dry-run", "--base", ""], "--base"],
  [["run", "--dry-run", "--base", "  "], "--base"],
  [["run", "--no-base"], "--base"],
  [["report", "verify", "verdicts.json", "--base", "  "], "--base"],
  [["init", "--root", ""], "--root"],
  [["init", "--no-root"], "--root"],
  [["init", "--config", ""], "--config"],
  [["init", "--config", "  "], "--config"],
  [["init", "--no-config"], "--config"],
  [["report", "create", "--base", ""], "--base"],
  [["report", "export", "--html", "--snapshot", "  "], "--snapshot"],
  [["report", "list", "--snapshot", "  "], "--snapshot"],
  [["config", "question", "methods", "--file", "  "], "--file"],
])("rejects explicit empty path or revision options: %j", async (args, flag) => {
  const f = fixture();
  const result = await cli(f.loaded.root, args);
  expect(result.code).toBe(2);
  expect(result.stderr).toContain(`${flag} needs a value`);
  expect(existsSync(join(f.loaded.root, ".argus"))).toBe(false);
});

test.each([[["report", "verify", ""]], [["report", "verify", "  "]]])(
  "rejects a blank verdict file path: %j",
  async (args) => {
    const f = fixture();
    const result = await cli(f.loaded.root, [...args, "--json"]);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "UsageError",
      message: "The verdict file needs a path",
      hint: "Use argus report verify <verdicts.json>",
    });
    expect(existsSync(join(f.loaded.root, ".argus"))).toBe(false);
  },
);

test.each([
  [["run", "--dry-run", "--limti", "1"]],
  [["run", "--json-output"]],
  [["report", "create", "--llm"]],
  [["report", "list", "--include-verfied"]],
  [["report", "export", "--typo"]],
  [["init", "--force"]],
])("rejects unknown options before side effects: %j", async (args) => {
  const f = fixture();
  const result = await cli(f.loaded.root, args);
  expect(result.code).toBe(2);
  expect(result.stderr).toContain("Unknown option");
  expect(existsSync(join(f.loaded.root, ".argus"))).toBe(false);
});

test("init rejects missing or non-directory roots before creating configuration state", async () => {
  const f = fixture();
  f.write("file.gd", "");
  for (const root of [join(f.directory, "missing"), join(f.loaded.root, "file.gd")]) {
    const result = await cli(f.loaded.root, ["init", "--root", root, "--config", f.loaded.path]);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain("existing directory");
    expect(existsSync(f.loaded.stateDir)).toBe(false);
  }
});

test("configuration can repair a moved root without weakening candidate validation", async () => {
  const f = fixture();
  expect((await cli(f.directory, ["init", "--root", f.loaded.root, "--config", f.loaded.path])).code).toBe(0);
  const moved = join(f.directory, "moved");
  renameSync(f.loaded.root, moved);
  const original = readFileSync(f.loaded.path, "utf8");
  const invalid = await cli(f.directory, ["config", "set", "root", "../missing", "--config", f.loaded.path]);
  expect(invalid.code).toBe(1);
  expect(readFileSync(f.loaded.path, "utf8")).toBe(original);
  const repaired = await cli(f.directory, ["config", "set", "root", "../moved", "--config", f.loaded.path]);
  expect(repaired.code).toBe(0);
  expect(loadConfig(f.loaded.path).root).toBe(realpathSync(moved));
  expect(loadConfig(f.loaded.path).config.root).toBe("../moved");
  expect((await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"])).code).toBe(0);
});

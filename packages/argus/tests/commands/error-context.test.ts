import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { initRepository } from "@r5n/cli-core/testing";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

const REFUSED_URL = "http://127.0.0.1:9/v1/review";
const FIXTURE_KEY = "error-context-fixture-key";
const UNWRITABLE_MODE = 0o500;
const OWNER_MODE = 0o700;

type Failure = { _tag: string; message: string; hint?: string; causes: string[] };

function failure(stdout: string): Failure {
  return JSON.parse(stdout).error;
}

function project(preset: "naming" | "all" = "naming") {
  const f = fixture(preset);
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.write("example.gd", "func value():\n    return 1\n");
  writeJson(f.loaded.path, f.loaded.config);
  return f;
}

test("a refused connection in run --json keeps the transport error in causes", async () => {
  const f = project();
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path, "--retries", "0", "--json"], {
    TYPESAFE_API_URL: REFUSED_URL,
    TYPESAFE_API_KEY: FIXTURE_KEY,
  });
  expect(result.code).toBe(1);
  const error = failure(result.stdout);
  expect(error._tag).toBe("RequestFailure");
  expect(error.causes.length).toBeGreaterThan(0);
  expect(error.causes.join("\n")).toMatch(/connect|refused|ECONNREFUSED/i);
  expect(result.stdout + result.stderr).not.toContain(FIXTURE_KEY);
});

test("a config whose root is missing names the resolved root and keeps the ENOENT cause", async () => {
  const f = project();
  const missing = join(f.directory, "missing-root");
  writeJson(f.loaded.path, { ...f.loaded.config, root: missing });
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(1);
  const error = failure(result.stdout);
  expect(error.message).toContain(missing);
  expect(error.causes.join("\n")).toContain("ENOENT");
});

test("a config with a non-string include entry names the config path and the field", async () => {
  const f = project();
  writeJson(f.loaded.path, { ...f.loaded.config, include: ["**/*.gd", 1] });
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(1);
  const error = failure(result.stdout);
  expect(error.message).toContain(f.loaded.path);
  expect(error.causes.join("\n")).toContain("include");
});

test("an invalid question field in the config names the question and the field", async () => {
  const f = project();
  const [question, ...rest] = f.loaded.config.questions.methods;
  const questions = { ...f.loaded.config.questions, methods: [{ ...question, minConfidence: 2 }, ...rest] };
  writeJson(f.loaded.path, { ...f.loaded.config, questions });
  const result = await cli(f.directory, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(1);
  const causes = failure(result.stdout).causes.join("\n");
  expect(causes).toContain("questions.methods[0]: minConfidence: Expected a probability between 0 and 1");
});

test("config question --file names the file and the field it rejects", async () => {
  const f = project();
  const [question] = f.loaded.config.questions.methods;
  const added = join(f.directory, "added.json");
  writeJson(added, { ...question, id: "added", hasComments: "yes" });
  const add = await cli(f.loaded.root, ["config", "question", "methods", "--file", added, "--config", f.loaded.path]);
  expect(add.code).toBe(1);
  expect(add.stderr).toContain(`${added}: hasComments: Expected true or false`);
  const patch = join(f.directory, "patch.json");
  writeJson(patch, { include: [1] });
  const edit = await cli(f.loaded.root, [
    "config",
    "question",
    "methods",
    String(question?.id),
    "--file",
    patch,
    "--config",
    f.loaded.path,
  ]);
  expect(edit.code).toBe(1);
  expect(edit.stderr).toContain(`${patch}: include: Expected a non-empty string`);
});

test("init below a regular file reports the path and its cause without claiming the file exists", async () => {
  const f = fixture();
  const file = join(f.directory, "plain-file");
  writeFileSync(file, "not a directory");
  for (const path of [join(file, "config.json"), join(file, "state", "config.json")]) {
    const result = await cli(f.loaded.root, ["init", "--config", path, "--json"]);
    expect(result.code).toBe(1);
    const error = failure(result.stdout);
    expect(error._tag).toBe("Exit");
    expect(error.message).toContain(dirname(path));
    expect(error.causes.length).toBeGreaterThan(0);
    expect(`${error.message} ${error.hint}`).not.toContain("never overwritten");
    expect(`${error.message} ${error.hint}`).not.toContain("already exists");
  }
  const existing = join(f.directory, "state", "config.json");
  expect((await cli(f.loaded.root, ["init", "--config", existing])).code).toBe(0);
  const again = await cli(f.loaded.root, ["init", "--config", existing, "--json"]);
  expect(again.code).toBe(1);
  expect(failure(again.stdout).hint).toContain("never overwritten");
});

test("config set root names a missing directory and config set include reports the validation cause", async () => {
  const f = project();
  const missing = join(f.directory, "absent");
  const root = await cli(f.loaded.root, ["config", "set", "root", missing, "--config", f.loaded.path]);
  expect(root.code).toBe(1);
  expect(root.stderr).toContain("Project root must be an existing directory");
  expect(root.stderr).toContain(missing);
  const include = await cli(f.loaded.root, ["config", "set", "include", '["src/**", 1]', "--config", f.loaded.path]);
  expect(include.code).toBe(1);
  expect(include.stderr).toContain("include");
  expect(include.stderr).not.toContain("bad banditype");
});

test("report export --html to an unwritable path reports its cause", async () => {
  const f = project();
  await f.evaluate();
  expect((await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path])).code).toBe(0);
  const locked = join(f.directory, "locked");
  mkdirSync(locked);
  chmodSync(locked, UNWRITABLE_MODE);
  try {
    const result = await cli(f.loaded.root, [
      "report",
      "export",
      "--html",
      join(locked, "viewer.html"),
      "--config",
      f.loaded.path,
      "--json",
    ]);
    expect(result.code).toBe(1);
    const error = failure(result.stdout);
    expect(error.message).toContain(join(locked, "viewer.html"));
    expect(error.causes.join("\n")).toMatch(/EACCES|permission/i);
  } finally {
    chmodSync(locked, OWNER_MODE);
  }
});

test("an unknown --base names the revision and the git operation that failed", async () => {
  const f = project("all");
  initRepository(f.loaded.root, { commit: "fixture" });
  const result = await cli(f.loaded.root, [
    "run",
    "--dry-run",
    "--base",
    "no-such-revision",
    "--config",
    f.loaded.path,
    "--json",
  ]);
  expect(result.code).toBe(1);
  const error = failure(result.stdout);
  expect(error.message).toContain("no-such-revision");
  expect(error.message).toContain("git rev-parse");
  expect(error.hint).toContain("--base");
});

import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { createAnalysis } from "../../src/composition/analysis";
import { collectChanges } from "../../src/contexts/ChangeContextBuilder";
import { ContextBuilder } from "../../src/contexts/ContextBuilder";
import { changeDiffs } from "../../src/contexts/change-diff";
import type { reportIndex } from "../../src/reports/report-index";
import { readBlobs } from "../../src/services/git-snapshot";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { writeJson } from "../../src/storage/EvaluationStore";
import { ReviewSnapshotStore } from "../../src/verification/ReviewSnapshotStore";
import { cli, fixture } from "../helpers";

const LARGE_BLOB_CHARACTERS = 70_000;
const REPEATED_IDS = 3000;
const POOLED_CHANGES = 20;

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...Bun.env, GIT_CONFIG_NOSYSTEM: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString();
}

function commitAll(cwd: string, message: string): void {
  git(cwd, "init", "--quiet");
  git(cwd, "add", ".");
  git(
    cwd,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    message,
  );
}

function changedTestResult<T extends { group: string; path: string }>(results: T[]): T | undefined {
  return results.find((item) => item.group === "changes" && item.path === "test.gd");
}

function storeBlob(cwd: string, content: string): string {
  const result = Bun.spawnSync(["git", "hash-object", "-w", "--stdin"], {
    cwd,
    env: { ...Bun.env, GIT_CONFIG_NOSYSTEM: "1" },
    stdin: Buffer.from(content),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

test("a baseline file with invalid syntax is supplied as text instead of blocking change reviews", async () => {
  const f = fixture("all");
  writeJson(f.loaded.path, f.loaded.config);
  f.write("a.ts", "export function stable() { return 1; }\n");
  f.write("b.ts", "export function broken( { return 2;\n");
  commitAll(f.loaded.root, "broken baseline");
  f.write("b.ts", "export function repaired() { return 2; }\n");
  const result = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(result.stderr).not.toContain("syntax not understood");
  expect(result.code).toBe(0);
  const change = JSON.parse(result.stdout).results.find(
    (item: { group: string; path: string }) => item.group === "changes" && item.path === "b.ts",
  );
  expect(change?.status).toBe("pending");
  expect(change?.contextReview.notes).toContainEqual(
    expect.stringMatching(/^baseline [a-f0-9]{12}:b\.ts could not be parsed/),
  );
});

test("baseline blobs are read in one batch with their exact contents, and a missing blob fails clearly", async () => {
  const f = fixture();
  git(f.loaded.root, "init", "--quiet");
  const contents = ["", "line one\nline two\n", "zażółć 🦊\r\nno trailing newline", "x".repeat(LARGE_BLOB_CHARACTERS)];
  const ids = contents.map((content) => storeBlob(f.loaded.root, content));
  const blobs = await readBlobs(f.loaded.root, [...ids, ...Array.from({ length: REPEATED_IDS }, () => ids[1] ?? "")]);
  expect(ids.map((id) => blobs.get(id))).toEqual(contents);
  expect(blobs.size).toBe(contents.length);
  expect(await readBlobs(f.loaded.root, [])).toEqual(new Map());
  await expect(readBlobs(f.loaded.root, [ids[0] ?? "", "0".repeat(40)])).rejects.toThrow(
    `Cannot read baseline blob ${"0".repeat(40)}`,
  );
});

test("unchanged baseline files reuse the parsed working-tree files", async () => {
  const f = fixture();
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.loaded.config.include = ["**/*.ts"];
  f.write("stable.ts", "export function stable() { return 1; }\n");
  f.write("changed.ts", "export function changed() { return 1; }\n");
  commitAll(f.loaded.root, "baseline");
  f.write("changed.ts", "export function changed() { return 2; }\n");
  const analysis = createAnalysis();
  const parsed: string[] = [];
  const parse = analysis.parse.bind(analysis);
  analysis.parse = async (path, source) => {
    parsed.push(path);
    return parse(path, source);
  };
  const project = await new ProjectScanner(analysis).scan(f.loaded, "HEAD");
  expect(parsed.sort()).toEqual(["changed.ts", "stable.ts"]);
  parsed.length = 0;
  const [change] = await collectChanges(f.loaded, project);
  expect(change?.path).toBe("changed.ts");
  expect(parsed).toEqual(["changed.ts"]);
  const before = change?.changeContext?.before;
  expect(before?.files.get("stable.ts")).toBe(project.files.get("stable.ts"));
  expect(before?.files.get("changed.ts")?.source).toContain("return 1");
  expect(before?.fileModes.get("stable.ts")).toBe("100644");
});

test("a reused baseline file still resolves its dependencies in the baseline version", async () => {
  const f = fixture();
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.loaded.config.include = ["**/*.ts"];
  f.write("price.ts", "export function price() { return 10; }\n");
  f.write("middle.ts", 'import { price } from "./price";\nexport function middle() { return price(); }\n');
  f.write("entry.ts", 'import { middle } from "./middle";\nexport function entry() { return middle(); }\n');
  commitAll(f.loaded.root, "baseline");
  f.write("price.ts", "export function price() { return 20; }\n");
  f.write("entry.ts", 'import { middle } from "./middle";\nexport function entry() { return middle() * 2; }\n');
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded, "HEAD");
  const changes = await collectChanges(f.loaded, project);
  const entry = changes.find((target) => target.path === "entry.ts");
  const question = f.loaded.config.questions.methods[0];
  if (!entry || !question) throw new Error("Missing fixture");
  const { related } = new ContextBuilder(project).build(entry, { ...question, context: "references" }, true);
  const text = (path: string) => related.find((source) => source.path === path)?.source;
  expect(text("before:price.ts")).toContain("return 10;");
  expect(text("before:price.ts")).not.toContain("return 20;");
  expect(text("after:price.ts")).toContain("return 20;");
  expect(text("before:middle.ts")).toContain("return price();");
});

test("pooled change diffs keep each file's diff at its own position", async () => {
  const changes = Array.from({ length: POOLED_CHANGES }, (_, index) => ({
    path: `dir ${index}/file.gd`,
    before: index % 3 === 2 ? undefined : { source: `value = ${index}\n`, mode: "100644" as const },
    after: index % 3 === 1 ? undefined : { source: `value = ${index + 100}\n`, mode: "100755" as const },
  }));
  const diffs = await changeDiffs(changes);
  expect(diffs).toHaveLength(changes.length);
  diffs.forEach((diff, index) => {
    if (index % 3 !== 2) expect(diff).toContain(`-value = ${index}`);
    if (index % 3 !== 1) expect(diff).toContain(`+value = ${index + 100}`);
  });
  expect(await changeDiffs([])).toEqual([]);
});

test("change reviews keep unresolved expressions out of JSON indexes and count them from the snapshot", async () => {
  const f = fixture("all");
  f.loaded.root = realpathSync(f.loaded.root);
  f.loaded.config.root = f.loaded.root;
  f.write("counter.gd", "class_name Counter\nfunc value():\n    return 1\n");
  f.write("test.gd", "func test_value():\n    return 1\n");
  writeJson(f.loaded.path, f.loaded.config);
  commitAll(f.loaded.root, "baseline");
  f.write(
    "test.gd",
    "func test_value():\n    var receiver = Counter.new()\n    receiver = mystery()\n    receiver.value()\n",
  );
  const checked = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(checked.code).toBe(0);
  expect(checked.stdout).not.toContain("mystery()");
  const created = await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(created.code).toBe(0);
  expect(created.stdout).not.toContain("mystery()");
  const saved = changedTestResult(new ReviewSnapshotStore(f.loaded).read().results);
  const expressions = saved?.contextReview.unresolved.flatMap((entry) => entry.expressions) ?? [];
  expect(saved?.contextReview.unresolved.map((entry) => entry.path)).toEqual(["after:test.gd"]);
  expect(expressions).toContain("mystery()");
  expect(saved?.contextReview.notes.join("\n")).not.toContain("mystery()");
  for (const output of [checked.stdout, created.stdout])
    expect(
      changedTestResult((JSON.parse(output) as ReturnType<typeof reportIndex>).results)?.contextReview.unresolvedCount,
    ).toBe(expressions.length);
});

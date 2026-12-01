import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ConfigManager } from "@r5n/cli-core";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { BumpType } from "../../src/domain";
import { PullRequestAnalyzer } from "../../src/services/PullRequestAnalyzer";
import type { SisyphusConfig } from "../../src/types";
import { writeGitHubPrShim } from "../helpers/pull-request";
import { createWorkspaceFixture } from "../helpers/workspace";

const roots: string[] = [];
const CORE_PATH = resolve(import.meta.dir, "../../../core/index.ts");
const CONSTANTS_PATH = resolve(import.meta.dir, "../../src/constants.ts");
const ANALYZER_PATH = resolve(import.meta.dir, "../../src/services/PullRequestAnalyzer.ts");

async function git(root: string, args: string[]) {
  const proc = Bun.spawn(["git", ...args], { cwd: root, stderr: "pipe", stdout: "pipe" });
  const [status, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  if (status !== 0) throw new Error(stderr);
  return stdout.trim();
}

async function fixture() {
  const root = createWorkspaceFixture([{ name: "@fixture/foo" }, { name: "@fixture/bar" }], "sisyphus-pr-analysis-");
  roots.push(root);
  await git(root, ["init", "-b", "main"]);
  await git(root, ["config", "user.name", "Fixture"]);
  await git(root, ["config", "user.email", "fixture@example.com"]);
  await git(root, ["config", "commit.gpgsign", "false"]);
  await git(root, ["config", "core.hooksPath", join(root, ".git/no-hooks")]);
  await git(root, ["remote", "add", "origin", "https://github.com/current/project.git"]);
  await git(root, ["add", "."]);
  await git(root, ["commit", "-m", "chore: initial"]);
  const commits: string[] = [];
  for (const name of ["foo", "bar"]) {
    writeFileSync(join(root, `packages/${name}/index.ts`), `export const ${name} = true;\n`);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", `feat: update ${name}`]);
    commits.push(await git(root, ["rev-parse", "HEAD"]));
  }
  const response = {
    commits,
    files: ["packages/foo/index.ts", "packages/bar/index.ts"].map((filename) => ({ filename, status: "modified" })),
    pr: {
      number: 7,
      title: "feat: update both packages",
      body: "Both packages changed",
      html_url: "https://github.com/current/project/pull/7",
      merged: true,
      merge_commit_sha: commits.at(-1),
      user: { login: "fixture" },
      base: { ref: "main" },
      head: { ref: "feature" },
      labels: [],
    },
  };
  const bin = join(root, "bin");
  writeGitHubPrShim(bin);
  writeFileSync(join(root, "response.json"), JSON.stringify(response));
  writeFileSync(join(root, "provider-calls"), "");
  return { bin, root };
}

async function analyse(f: Awaited<ReturnType<typeof fixture>>, url?: string) {
  const source = `
import { ConfigManager } from ${JSON.stringify(CORE_PATH)};
import { SISYPHUS_DEFAULT_CONFIG } from ${JSON.stringify(CONSTANTS_PATH)};
import { PullRequestAnalyzer } from ${JSON.stringify(ANALYZER_PATH)};
const config = new ConfigManager(".sisyphus/config.json", SISYPHUS_DEFAULT_CONFIG);
try {
  const result = await new PullRequestAnalyzer(config).analyze(${JSON.stringify(url)});
  console.log(JSON.stringify({ ...result, packages: [...result.packages].sort() }));
} catch (error) { console.error(error.message); process.exitCode = 1; }
`;
  const proc = Bun.spawn([process.execPath, "--eval", source], {
    cwd: f.root,
    env: {
      ...process.env,
      PATH: `${f.bin}:${process.env.PATH}`,
      SIS_TEST_RESPONSE: join(f.root, "response.json"),
      SIS_TEST_CALLS: join(f.root, "provider-calls"),
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("PullRequestAnalyzer", () => {
  test.each(["https://github.com/foreign/project/pull/7", "https://github.com/current/other/pull/7"])(
    "rejects another repository URL before fetching its PR number from origin: %s",
    async (url) => {
      const f = await fixture();
      const result = await analyse(f, url);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("PR URL does not match this repository");
      expect(readFileSync(join(f.root, "provider-calls"), "utf8")).not.toContain("/pulls/7");
    },
  );

  test("analyses every commit in a rebased PR when its merge tip matches the provider commit list", async () => {
    const result = await analyse(await fixture());
    expect(result.exitCode).toBe(0);
    const analysis = JSON.parse(result.stdout);
    expect(analysis.packages).toEqual(["@fixture/bar", "@fixture/foo"]);
    expect(analysis.commits.map((commit: { subject: string }) => commit.subject)).toEqual([
      "feat: update foo",
      "feat: update bar",
    ]);
  });

  test("records the rebased commits of a rebase-merged PR rather than one synthetic tip commit", async () => {
    const f = await fixture();
    const response = JSON.parse(readFileSync(join(f.root, "response.json"), "utf8"));
    const originals: string[] = response.commits;
    await git(f.root, ["branch", "feature"]);
    await git(f.root, ["reset", "--quiet", "--hard", "HEAD~2"]);
    writeFileSync(join(f.root, "README.md"), "main moved on\n");
    await git(f.root, ["add", "."]);
    await git(f.root, ["commit", "-m", "docs: unrelated"]);
    await git(f.root, ["cherry-pick", ...originals]);
    const rebasedTip = await git(f.root, ["rev-parse", "HEAD"]);
    const rebased = (await git(f.root, ["rev-list", "--max-count=2", "--reverse", "HEAD"])).split("\n");
    expect(rebased).not.toEqual(originals);
    response.pr.merge_commit_sha = rebasedTip;
    writeFileSync(join(f.root, "response.json"), JSON.stringify(response));

    const result = await analyse(f);

    expect(result.exitCode).toBe(0);
    const analysis = JSON.parse(result.stdout);
    expect(analysis.commits.map((commit: { hash: string }) => commit.hash)).toEqual(
      rebased.map((hash) => hash.slice(0, 7)),
    );
    expect(analysis.commits.map((commit: { subject: string }) => commit.subject)).toEqual([
      "feat: update foo",
      "feat: update bar",
    ]);
  });

  test("an open PR whose head is not fetched reports the missing refs instead of no affected packages", async () => {
    const f = await fixture();
    const response = JSON.parse(readFileSync(join(f.root, "response.json"), "utf8"));
    response.pr.merged = false;
    response.pr.head.ref = "not-fetched";
    writeFileSync(join(f.root, "response.json"), JSON.stringify(response));

    const result = await analyse(f);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Commits between main and not-fetched are not available locally");
  });

  test("falls back to the PR files when the rebased commits do not match the PR commits", async () => {
    const f = await fixture();
    const response = JSON.parse(readFileSync(join(f.root, "response.json"), "utf8"));
    writeFileSync(join(f.root, "packages/foo/other.ts"), "export {};\n");
    await git(f.root, ["add", "."]);
    await git(f.root, ["commit", "-m", "fix: something else"]);
    response.pr.merge_commit_sha = await git(f.root, ["rev-parse", "HEAD"]);
    response.commits = [response.commits[0], "0000000000000000000000000000000000000000"];
    writeFileSync(join(f.root, "response.json"), JSON.stringify(response));

    const result = await analyse(f);

    expect(result.exitCode).toBe(0);
    const analysis = JSON.parse(result.stdout);
    expect(analysis.commits).toHaveLength(1);
    expect(analysis.commits[0].subject).toBe("feat: update both packages");
  });
});

describe("PullRequestAnalyzer bump inference", () => {
  const analyzer = new PullRequestAnalyzer(
    new ConfigManager<SisyphusConfig>("/nonexistent/.sisyphus/config.json", SISYPHUS_DEFAULT_CONFIG),
  );

  test.each([
    ["fix: handle non-breaking schema update", BumpType.Patch],
    ["test: debug output", BumpType.Patch],
    ["refactor: defeat flaky retry", BumpType.Patch],
    ["feat(core): add option", BumpType.Minor],
    ["feat!: drop node 18", BumpType.Major],
    ["Update the readme", null],
    ["Fix the build", null],
  ])("infers %j as %p from the conventional commit type, not substrings", (title, expected) => {
    expect(analyzer.inferBumpFromTitle(title)).toBe(expected);
  });

  test("takes the highest bump across every matching label", () => {
    expect(analyzer.inferBumpFromLabels(["bug", "breaking-change"])).toBe(BumpType.Major);
    expect(analyzer.inferBumpFromLabels(["docs", "enhancement"])).toBe(BumpType.Minor);
    expect(analyzer.inferBumpFromLabels(["unrelated"])).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, isolatedGitEnv } from "@r5n/cli-core/testing";

const TEMPLATE_ROOT = join(import.meta.dir, "../../src/ci/templates/github");
const CREATE_STONE_TEMPLATE = join(TEMPLATE_ROOT, "sis-create-stone.yml");
const RELEASE_TEMPLATE = join(TEMPLATE_ROOT, "sis-release.yml");
const BASE_BRANCH = "main";
const EXPRESSION = /\$\{\{\s*([^}]+?)\s*\}\}/g;

type Concurrency = { group: string; "cancel-in-progress": boolean };
type Step = { name?: string; run?: string; env?: Record<string, string> };
type Job = { if?: string; needs?: string | string[]; concurrency?: Concurrency; steps: Step[] };
type Workflow = { concurrency?: Concurrency; jobs: Record<string, Job> };
type EventContext = Record<string, string>;

async function readWorkflow(path: string): Promise<Workflow> {
  return Bun.YAML.parse(await Bun.file(path).text()) as Workflow;
}

function mergedPullRequest(number: number): EventContext {
  return {
    "github.event.pull_request.base.ref": BASE_BRANCH,
    "github.event.pull_request.number": String(number),
    "github.ref": `refs/pull/${number}/merge`,
    "github.ref_name": `${number}/merge`,
  };
}

const pushToBase: EventContext = { "github.ref": `refs/heads/${BASE_BRANCH}`, "github.ref_name": BASE_BRANCH };

function evaluate(template: string, context: EventContext): string {
  return template.replace(EXPRESSION, (_, expression: string) => {
    const value = context[expression];
    if (value === undefined) throw new Error(`No value for ${expression} in this event`);
    return value;
  });
}

function concurrencyGroup(workflow: Workflow, job: string, context: EventContext): string | null {
  const concurrency = workflow.jobs[job]?.concurrency ?? workflow.concurrency;
  return concurrency ? evaluate(concurrency.group, context) : null;
}

describe("GitHub create-stone concurrency", () => {
  test("serialises release PR updates from every merged PR and push on the same base branch", async () => {
    const workflow = await readWorkflow(CREATE_STONE_TEMPLATE);
    const groups = [
      concurrencyGroup(workflow, "release-pr", mergedPullRequest(1)),
      concurrencyGroup(workflow, "release-pr", mergedPullRequest(2)),
      concurrencyGroup(workflow, "handle-push", pushToBase),
    ];

    expect(groups[0]).not.toBeNull();
    expect(new Set(groups).size).toBe(1);
    expect(workflow.jobs["release-pr"]?.concurrency?.["cancel-in-progress"]).toBe(false);
    expect(workflow.jobs["handle-push"]?.concurrency?.["cancel-in-progress"]).toBe(false);
    const releaseWorkflow = await readWorkflow(RELEASE_TEMPLATE);
    expect(groups[0]).not.toBe(releaseWorkflow.concurrency?.group);
  });

  test("never queues stone creation where a newer merge could cancel it", async () => {
    const workflow = await readWorkflow(CREATE_STONE_TEMPLATE);

    expect(workflow.concurrency).toBeUndefined();
    expect(workflow.jobs["handle-merge"]?.concurrency).toBeUndefined();
    expect(workflow.jobs["handle-merge"]?.steps.some((step) => step.run?.includes("roll --pr"))).toBe(false);
  });

  test("updates the release PR only after the stone reached the base branch", async () => {
    const job = (await readWorkflow(CREATE_STONE_TEMPLATE)).jobs["release-pr"];

    expect(job?.needs).toBe("handle-merge");
    expect(job?.if).toBe("needs.handle-merge.outputs.status == 'created'");
    expect(job?.steps.at(-1)?.run).toBe("sis roll --pr");
  });
});

describe("create-stone dependencies", () => {
  test("GitHub jobs never install project dependencies that could dirty the lockfile", async () => {
    const workflow = await readWorkflow(CREATE_STONE_TEMPLATE);
    const installs = Object.values(workflow.jobs).flatMap((job) =>
      job.steps.filter((step) => step.run?.trim() === "bun install"),
    );

    expect(Object.keys(workflow.jobs).length).toBeGreaterThan(0);
    expect(installs).toEqual([]);
  });

  test("GitLab jobs never install project dependencies that could dirty the lockfile", async () => {
    const template = await Bun.file(join(TEMPLATE_ROOT, "../gitlab/sis-create-stone.yml")).text();

    expect(template).toContain("sis roll --pr");
    expect(template).not.toMatch(/^\s*- bun install\s*$/m);
  });
});

describe("create-stone commands", () => {
  const RETIRED_COMMAND = /\bsis (pr|actions|migrate|stone (list|show|delete|edit|merge))\b/;
  const TEMPLATES = [
    "github/sis-create-stone.yml",
    "github/sis-release.yml",
    "gitlab/sis-create-stone.yml",
    "gitlab/sis-release.yml",
  ];

  test.each(["github", "gitlab"])(
    "the %s template creates stones with version --from-pr and updates the PR with roll --pr",
    async (provider) => {
      const template = await Bun.file(join(TEMPLATE_ROOT, `../${provider}/sis-create-stone.yml`)).text();

      expect(template).toContain('sis version --from-pr --url "');
      expect(template).toContain("--yes --json");
      expect(template).toContain("sis roll --pr");
      expect(template).not.toContain("roll --pr --yes");
    },
  );

  test.each(TEMPLATES)("%s calls no retired command", async (name) => {
    const template = await Bun.file(join(TEMPLATE_ROOT, "..", name)).text();

    expect(template).not.toMatch(RETIRED_COMMAND);
  });
});

describe("GitHub stone push", () => {
  let root: string;

  async function clone(name: string): Promise<string> {
    const path = join(root, name);
    await git(root, "clone", "-q", "--branch", BASE_BRANCH, join(root, "remote.git"), path);
    await git(path, "config", "user.name", "Fixture");
    await git(path, "config", "user.email", "fixture@example.com");
    await git(path, "config", "commit.gpgsign", "false");
    return path;
  }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sisyphus-stone-push-"));
    await git(root, "init", "-q", "--bare", "-b", BASE_BRANCH, "remote.git");
    const seed = join(root, "seed");
    await git(root, "init", "-q", "-b", BASE_BRANCH, seed);
    writeFileSync(join(seed, "README.md"), "seed\n");
    await git(seed, "add", ".");
    await git(seed, "-c", "user.name=F", "-c", "user.email=f@example.com", "commit", "-qm", "seed");
    await git(seed, "push", "-q", join(root, "remote.git"), `HEAD:${BASE_BRANCH}`);
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  test("rebases onto a base branch that moved after checkout instead of failing", async () => {
    const workflow = await readWorkflow(CREATE_STONE_TEMPLATE);
    const step = workflow.jobs["handle-merge"]?.steps.find((candidate) => candidate.name === "Commit and push stone");
    if (!step?.run) throw new Error("Expected a stone commit step");
    const job = await clone("job");
    await git(job, "checkout", "-q", "--detach");
    mkdirSync(join(job, ".sisyphus/stones"), { recursive: true });
    writeFileSync(join(job, ".sisyphus/stones/0002-second.json"), '{"id":"0002-second"}\n');
    const other = await clone("other");
    mkdirSync(join(other, ".sisyphus/stones"), { recursive: true });
    writeFileSync(join(other, ".sisyphus/stones/0001-first.json"), '{"id":"0001-first"}\n');
    await git(other, "add", ".");
    await git(other, "commit", "-qm", "chore: add stone from PR #1");
    await git(other, "push", "-q", "origin", `HEAD:${BASE_BRANCH}`);

    const result = await Bun.$`bash -e -c ${step.run}`
      .cwd(job)
      .env(isolatedGitEnv({ BASE_REF: BASE_BRANCH, PR_NUMBER: "2" }))
      .nothrow()
      .quiet();

    expect(result.exitCode).toBe(0);
    const remote = join(root, "remote.git");
    expect(await git(remote, "log", "--format=%s", BASE_BRANCH)).toBe(
      ["chore: add stone from PR #2", "chore: add stone from PR #1", "seed"].join("\n"),
    );
    expect((await git(remote, "ls-tree", "-r", "--name-only", BASE_BRANCH)).split("\n")).toEqual([
      ".sisyphus/stones/0001-first.json",
      ".sisyphus/stones/0002-second.json",
      "README.md",
    ]);
  });
});

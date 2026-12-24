import { describe, expect, test } from "bun:test";
import { parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import type { GateKind, GateResult, NextAction } from "../../src/domain/types";
import { ari, ariJson, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

type DoneResult = {
  task: string;
  outcome: "advanced" | "done" | "failed" | "blocked";
  stage: string;
  attempts: number;
  gates: GateResult[];
  next: { stage: string; instruction: string } | null;
};
type ScopeResult = { ok: boolean; task: string | null; outside: string[] };

const FEATURE_CHECK = "ls src/feature.txt";
const MINI_PACK = "name: mini\ndescription: A short pack\nstages:\n";
const MINI_STAGE = (name: string): string =>
  `  - name: ${name}\n    instruction: Do the ${name} part.\n    gates: [{ kind: checks, select: all, expect: pass }]\n`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));

function featureContract(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { feature: { run: FEATURE_CHECK } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
    scope: ["src/**"],
    title: "Add the feature",
    ...overrides,
  };
}

function writeEntry(id: string, created: string, text: string): void {
  const entry = {
    created,
    id,
    kind: "fact" as const,
    scope: [],
    sources: [],
    status: "active" as const,
    supersededBy: null,
    supersedes: [],
    text,
  };
  repo.write(`.ari/knowledge/${id}.md`, serialiseEntry(entry));
}

function failing(gates: readonly GateResult[]): GateKind[] {
  return gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
}

describe("basic pack", () => {
  test("a task goes from new to done only once its checks pass", async () => {
    await expectOk(repo, ["install"]);
    const id = await startedTask(repo, featureContract());

    const refused = await ari(repo, ["done", "--json"]);
    expect(refused.exitCode).toBe(1);
    const failure = JSON.parse(refused.stdout) as DoneResult;
    expect(failure).toMatchObject({ attempts: 1, outcome: "failed", stage: "implement", task: id });
    expect(failing(failure.gates)).toEqual(["checks"]);

    const text = await ari(repo, ["done"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("FAIL checks: 0 of 1 check passed");
    expect(text.stdout).toContain(`feature (${FEATURE_CHECK}) output:\n      ls: `);
    expect(text.stdout).toContain("Stage implement failed: attempt 2 of 3");

    repo.write("src/feature.txt", "ready\n");
    const finished = await ari(repo, ["done", "--json"]);
    expect(finished.exitCode).toBe(0);
    expect(JSON.parse(finished.stdout)).toMatchObject({ outcome: "done", task: id });
    expect((await ariJson<{ tasks: object[] }>(repo, ["task"])).tasks).toEqual([
      { id, pack: "basic", status: "done", title: "Add the feature" },
    ]);
    expect((await ariJson<NextAction>(repo, ["next"])).action).toBe("new");
  });

  test("a change outside the scope fails 'ari scope' and the scope gate", async () => {
    await expectOk(repo, ["install"]);
    const id = await startedTask(repo, featureContract());
    repo.write("src/feature.txt", "ready\n");
    repo.write("docs/notes.md", "outside\n");

    const scope = await ari(repo, ["scope", "--json"]);
    expect(scope.exitCode).toBe(1);
    expect(JSON.parse(scope.stdout) as ScopeResult).toMatchObject({ ok: false, outside: ["docs/notes.md"], task: id });

    const done = await ari(repo, ["done", "--json"]);
    expect(done.exitCode).toBe(1);
    expect(failing((JSON.parse(done.stdout) as DoneResult).gates)).toEqual(["scope"]);
  });

  test("finishing a task leaves a duplicate knowledge entry to the sleep pass, which archives it", async () => {
    await expectOk(repo, ["install"]);
    writeEntry("fixture-needs-git", "2026-11-01", "The fixture needs a real git repository.");
    writeEntry("fixture-needs-git-2", "2026-11-02", "the fixture needs a real  git repository.");
    await startedTask(repo, featureContract());
    repo.write("src/feature.txt", "ready\n");
    const status = (): string =>
      parseEntry("fixture-needs-git-2", repo.read(".ari/knowledge/fixture-needs-git-2.md")).status;

    const finished = await ariJson<{ outcome: string; sleep?: unknown }>(repo, ["done"]);

    expect(finished.outcome).toBe("done");
    expect(finished.sleep).toBeUndefined();
    expect(status()).toBe("active");

    const pass = await ariJson<{ archived: unknown[] }>(repo, ["memory", "--sleep"]);

    expect(pass.archived).toEqual([
      { id: "fixture-needs-git-2", reason: "duplicate", supersededBy: "fixture-needs-git" },
    ]);
    expect(status()).toBe("archived");
  });
});

describe("tdd pack", () => {
  test("red needs a failing check, then green and refactor need it to pass", async () => {
    await expectOk(repo, ["install", "--pack", "tdd"]);
    const id = await startedTask(repo, featureContract());

    const red = await ariJson<DoneResult>(repo, ["done"]);
    expect(red).toMatchObject({ next: { stage: "green" }, outcome: "advanced", stage: "red" });

    const stillRed = await ari(repo, ["done", "--json"]);
    expect(stillRed.exitCode).toBe(1);
    expect(JSON.parse(stillRed.stdout)).toMatchObject({ outcome: "failed", stage: "green" });

    repo.write("src/feature.txt", "green\n");
    expect(await ariJson<DoneResult>(repo, ["done"])).toMatchObject({
      next: { stage: "refactor" },
      outcome: "advanced",
    });
    expect(await ariJson<DoneResult>(repo, ["done"])).toMatchObject({ outcome: "done", stage: "refactor", task: id });
  });
});

describe("ari next for the task that this worktree holds", () => {
  test("names a fix when its stage left its pack or its contract cannot be read", async () => {
    await expectOk(repo, ["install"]);
    repo.write(".ari/packs/mini.yaml", `${MINI_PACK}${MINI_STAGE("first")}${MINI_STAGE("second")}`);
    const id = await startedTask(repo, featureContract({ pack: "mini" }));
    repo.write("src/feature.txt", "ready\n");
    await expectOk(repo, ["done"]);
    repo.write(".ari/packs/mini.yaml", `${MINI_PACK}${MINI_STAGE("first")}`);

    const cut = await ari(repo, ["next", "--json"]);

    expect(cut.exitCode).toBe(0);
    expect(JSON.parse(cut.stdout)).toEqual({
      action: "fix",
      commands: ["ari next"],
      instruction: `Task "${id}" is at stage 1, but pack "mini" has 1. Restore the stages of pack "mini" in .ari/packs/mini.yaml`,
      stage: null,
      task: id,
    });

    repo.write(`.ari/tasks/${id}.md`, "no front matter\n");
    const broken = await ari(repo, ["next", "--json"]);

    expect(broken.exitCode).toBe(0);
    expect(JSON.parse(broken.stdout)).toMatchObject({ action: "fix", commands: ["ari next"], task: id });
  });
});

describe("usage errors", () => {
  test("a required option that is missing exits 2", async () => {
    await expectOk(repo, ["install"]);
    const result = await ari(repo, ["approve", "some-task", "--contract"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--contract needs --reason with a non-empty text");
  });
});

describe("git pre-commit hook", () => {
  test("refuses a commit that stages a file outside the active task's scope", async () => {
    await expectOk(repo, ["install"]);
    await startedTask(repo, featureContract());
    await expectOk(repo, ["install", "--git-hooks"]);
    repo.write("docs/notes.md", "outside\n");
    await repo.git("add", "docs/notes.md");

    const commit = Bun.spawnSync(["git", "commit", "--quiet", "--message", "outside"], {
      cwd: repo.root,
      env: cliEnv(repo),
      stdin: "ignore",
    });
    expect(commit.exitCode).not.toBe(0);
    expect(commit.stderr.toString()).toContain("docs/notes.md");
    expect(await repo.git("log", "--format=%s", "-1")).not.toBe("outside");
  });

  test("lets commits and pushes through on a branch that predates .ari", async () => {
    await repo.git("branch", "before-ari");
    await expectOk(repo, ["install"]);
    await repo.commitAll("set up ari");
    await expectOk(repo, ["install", "--git-hooks"]);
    await repo.git("checkout", "--quiet", "before-ari");
    repo.write("notes.md", "written on an old branch\n");
    await repo.git("add", "notes.md");

    const commit = Bun.spawnSync(["git", "commit", "--quiet", "--message", "old branch"], {
      cwd: repo.root,
      env: cliEnv(repo),
      stdin: "ignore",
    });
    const verified = await ari(repo, ["verify", "--json"]);

    expect(commit.exitCode, commit.stderr.toString()).toBe(0);
    expect(await repo.git("log", "--format=%s", "-1")).toBe("old branch");
    expect(verified.exitCode).toBe(0);
    expect(JSON.parse(verified.stdout)).toMatchObject({ failed: [], tasks: [] });
  });
});

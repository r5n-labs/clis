import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import type { GateKind, GateResult, NextAction } from "../../src/domain/types";
import { ari, ariJson, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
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

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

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
    await expectOk(repo, ["init"]);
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
    expect((await ariJson<{ tasks: object[] }>(repo, ["list"])).tasks).toEqual([
      { id, pack: "basic", status: "done", title: "Add the feature" },
    ]);
    expect((await ariJson<NextAction>(repo, ["next"])).action).toBe("new");
  });

  test("a change outside the scope fails 'ari scope' and the scope gate", async () => {
    await expectOk(repo, ["init"]);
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

  test("finishing a task runs the sleep pass, which archives a duplicate knowledge entry", async () => {
    await expectOk(repo, ["init"]);
    writeEntry("fixture-needs-git", "2026-11-01", "The fixture needs a real git repository.");
    writeEntry("fixture-needs-git-2", "2026-11-02", "the fixture needs a real  git repository.");
    await startedTask(repo, featureContract());
    repo.write("src/feature.txt", "ready\n");

    const finished = await ariJson<{ sleep: { archived: unknown[] } | null }>(repo, ["done"]);

    expect(finished.sleep?.archived).toEqual([
      { id: "fixture-needs-git-2", reason: "duplicate", supersededBy: "fixture-needs-git" },
    ]);
    expect(parseEntry("fixture-needs-git-2", repo.read(".ari/knowledge/fixture-needs-git-2.md")).status).toBe(
      "archived",
    );
  });
});

describe("tdd pack", () => {
  test("red needs a failing check, then green and refactor need it to pass", async () => {
    await expectOk(repo, ["init", "--pack", "tdd"]);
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

describe("usage errors", () => {
  test("a required option that is missing exits 2", async () => {
    await expectOk(repo, ["init"]);
    const result = await ari(repo, ["amend", "some-task"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--reason is required");
  });

  test("an unknown option exits 2", async () => {
    const result = await ari(repo, ["next", "--bogus"]);
    expect(result.exitCode).toBe(2);
  });
});

describe("git pre-commit hook", () => {
  test("refuses a commit that stages a file outside the active task's scope", async () => {
    await expectOk(repo, ["init"]);
    await startedTask(repo, featureContract());
    await expectOk(repo, ["hooks", "install", "--agent", "git"]);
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
});

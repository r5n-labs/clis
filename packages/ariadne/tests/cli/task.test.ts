import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, cliEnv, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };
type Created = { id: string; contractPath: string; pack: string; status: string; title: string };

const BRACE_GLOBS = ["src/{a,b}/**", "docs/**"];
const EXECUTABLE_MODE = 0o755;
const WORKTREE_FAILURE = "simulated worktree list failure";
const FAILING_WORKTREE_LIST = (git: string): string =>
  `#!/bin/sh\nfor arg in "$@"; do\n  if [ "$arg" = worktree ]; then echo "fatal: ${WORKTREE_FAILURE}" >&2; exit 128; fi\ndone\nexec "${git}" "$@"\n`;
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function created(title = FIELDS.title): Promise<Created> {
  const task = await ariJson<Created>(repo, ["task", "--new", title]);
  repo.write(task.contractPath, contractText({ ...FIELDS, title }));
  await repo.commitAll(`contract ${task.id}`);
  return task;
}

async function usageError(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}`).toBe(2);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error.hint.length, `the hint of ari ${args.join(" ")}`).toBeGreaterThan(0);
  return error;
}

describe("ari task", () => {
  test("--new creates a draft and prints the old new document; --scope keeps brace globs whole", async () => {
    const task = await ariJson<Created>(repo, [
      "task",
      "--new",
      "Two globs",
      "--pack",
      "basic",
      "--scope",
      BRACE_GLOBS.join(","),
    ]);

    expect(task).toEqual({
      contractPath: ".ari/tasks/two-globs.md",
      id: "two-globs",
      pack: "basic",
      status: "draft",
      title: "Two globs",
    });
    const front = Bun.YAML.parse(repo.read(task.contractPath).split("---")[1] ?? "") as { scope: string[] };
    expect(front.scope).toEqual(BRACE_GLOBS);
    const text = await expectOk(repo, ["task", "--new", "Another one"]);
    expect(text.stdout).toContain("then run 'ari task another-one --start'");
  });

  test("bare lists, --status filters, and an id shows one task", async () => {
    const first = await created("First task");
    const second = await created("Second task");
    await expectOk(repo, ["task", second.id, "--ready"]);

    const all = await ariJson<{ tasks: { id: string; status: string }[]; invalid: unknown[] }>(repo, ["task"]);
    expect(all.tasks.map((task) => [task.id, task.status])).toEqual([
      [first.id, "draft"],
      [second.id, "ready"],
    ]);
    expect(all.invalid).toEqual([]);
    const ready = await ariJson<{ tasks: { id: string }[] }>(repo, ["task", "--status", "ready"]);
    expect(ready.tasks.map((task) => task.id)).toEqual([second.id]);

    const shown = await ariJson<{ task: { contract: { id: string } }; stage: string | null; active: boolean }>(repo, [
      "task",
      first.id,
    ]);
    expect(Object.keys(shown).sort()).toEqual(["active", "instruction", "stage", "task"]);
    expect(shown).toMatchObject({ active: false, stage: null, task: { contract: { id: first.id } } });
  });

  test("--ready, --start and --block print the old documents", async () => {
    const { id } = await created();

    expect(await ariJson<object>(repo, ["task", id, "--ready"])).toEqual({ id, status: "ready" });
    const started = await ariJson<Record<string, unknown>>(repo, ["task", id, "--start"]);
    expect(Object.keys(started).sort()).toEqual(["base", "id", "instruction", "stage"]);
    expect(started).toMatchObject({ id, stage: "implement" });
    expect(await ariJson<object>(repo, ["task", id, "--block", "Which format?"])).toEqual({
      id,
      question: "Which format?",
      status: "blocked",
    });
    const text = await ari(repo, ["task", id]);
    expect(text.stdout).toContain("Question: Which format?");
  });

  test("--start on a draft makes it ready first and prints the start document", async () => {
    const { id } = await created();

    const started = await ariJson<{ id: string; stage: string }>(repo, ["task", id, "--start"]);

    expect(started).toMatchObject({ id, stage: "implement" });
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status).toBe("active");
  });

  test("a draft whose start fails stays ready, and the error says so", async () => {
    const { id } = await created();
    repo.write("src/dirty.txt", "uncommitted\n");

    const result = await ari(repo, ["task", id, "--start", "--json"]);

    expect(result.exitCode).toBe(1);
    expect((JSON.parse(result.stdout) as Failure).error.message).toContain(
      `(task "${id}" was made ready and stays ready)`,
    );
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status).toBe("ready");
  });

  test("a draft whose start fails in git stays ready, and the error says so", async () => {
    const { id } = await created();
    const bin = join(repo.parent, "failing-git");
    const git = Bun.which("git") ?? "git";
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), FAILING_WORKTREE_LIST(git));
    chmodSync(join(bin, "git"), EXECUTABLE_MODE);

    const result = await ari(repo, ["task", id, "--start", "--json"], { env: { PATH: `${bin}:${cliEnv(repo).PATH}` } });

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout) as Failure;
    expect(error.message).toContain(WORKTREE_FAILURE);
    expect(error.message).toContain(`(task "${id}" was made ready and stays ready)`);
    expect(error.hint).toBe(`Run 'ari task ${id} --start' again once the cause is fixed`);
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status).toBe("ready");
  });

  test.each([
    ["two modes", ["task", "x", "--ready", "--start"], "--ready and --start exclude each other"],
    ["--new and --block", ["task", "--new", "A", "--block", "Q"], "--block and --new exclude each other"],
    ["a missing id for --ready", ["task", "--ready"], "--ready needs a task id"],
    ["a missing id for --start", ["task", "--start"], "--start needs a task id"],
    ["a missing id for --block", ["task", "--block", "Why?"], "--block needs a task id"],
    ["an id with --new", ["task", "x", "--new", "Title"], "--new takes a title, not a task id"],
    ["an extra id", ["task", "x", "y"], "Unexpected argument: y"],
    ["--pack without --new", ["task", "--pack", "tdd"], "--pack applies only with --new"],
    ["--scope without --new", ["task", "x", "--ready", "--scope", "src/**"], "--scope applies only with --new"],
    ["--status with an id", ["task", "x", "--status", "ready"], "--status filters the list of tasks"],
    ["--status with a mode", ["task", "--new", "A", "--status", "ready"], "--status filters the list of tasks"],
    ["an empty --new", ["task", "--new", " "], "--new needs a non-empty text"],
    ["an empty --block", ["task", "x", "--block", ""], "--block needs a non-empty text"],
  ])("%s is a usage error with a hint", async (_name, args, message) => {
    const error = await usageError(args);

    expect(error.message).toContain(message);
  });

  test("the hint shows the right form", async () => {
    expect((await usageError(["task", "--start"])).hint).toBe("Run 'ari task <id> --start'");
    expect((await usageError(["task", "x", "--block", " "])).hint).toBe("Run 'ari task <id> --block <question>'");
    expect((await usageError(["task", "--pack", "tdd"])).hint).toBe("Run 'ari task --new <title> --pack <value>'");
  });
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ContextPack } from "../../src/services/context";
import { stateDirectory } from "../../src/services/store";
import { completeStage } from "../../src/services/workflow";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { clock } from "../helpers/tasks";
import { activeTask, addEntries, ari, ariJson, basicTask, entry, finishActive } from "./helpers";

const FAILING_CHECK = "test -f src/done.txt || { echo missing done file; exit 1; }";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

async function seededTask(): Promise<string> {
  addEntries(
    repo,
    entry({ id: "rule-in", kind: "constraint", scope: ["src/**"], text: "Keep src files ASCII." }),
    entry({ id: "rule-out", kind: "constraint", scope: ["docs/**"], text: "Docs use British English." }),
    entry({ id: "global-decision", kind: "decision", text: "Releases run from develop." }),
    entry({ id: "greeting-fact", text: "The greeting lives in src/greeting.txt." }),
    entry({ id: "unrelated", text: "The CI runners are macOS." }),
  );
  const id = await activeTask(repo, basicTask("Add a greeting", { checks: { works: { run: FAILING_CHECK } } }));
  expect((await completeStage(repo.root, { clock })).outcome).toBe("failed");
  expect(ari(repo, "note", "Remember", "the", "fixture").exitCode).toBe(0);
  return id;
}

function utf8Tokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

describe("ari context", () => {
  test("orders the sections, ranks knowledge and feeds the used ids into ari done", async () => {
    const id = await seededTask();

    const { data, exitCode } = ariJson<ContextPack>(repo, "context");

    expect(exitCode).toBe(0);
    expect(data.sections.map((section) => section.name)).toEqual([
      "task",
      "contract",
      "failure",
      "rules",
      "notes",
      "knowledge",
      "journal",
    ]);
    expect(data.knowledge.slice(0, 3)).toEqual(["rule-in", "global-decision", "greeting-fact"]);
    expect([...data.knowledge].sort()).toEqual([
      "global-decision",
      "greeting-fact",
      "rule-in",
      "rule-out",
      "unrelated",
    ]);
    expect(data.omitted).toEqual([]);
    expect(data.sha256).toBe(createHash("sha256").update(data.text).digest("hex"));
    expect(data.estimatedTokens).toBe(utf8Tokens(data.text));
    expect(data.text).toContain("missing done file");
    expect(data.text).toContain("Remember the fixture");

    repo.write("src/done.txt", "done\n");
    const done = await finishActive(repo);
    expect(done.record.knowledgeUsed).toEqual([...data.knowledge].sort());
    expect(id).toBe(done.contract.id);
  });

  test("keeps the pack within the budget, footer included, and counts what it left out", async () => {
    await seededTask();
    const full = ariJson<ContextPack>(repo, "context").data;
    const budget = full.estimatedTokens - 1;

    const trimmed = ariJson<ContextPack>(repo, "context", "--budget", String(budget)).data;

    expect(trimmed.estimatedTokens).toBeLessThanOrEqual(budget);
    expect(trimmed.omitted.length).toBeGreaterThan(0);
    expect(trimmed.text.split("\n").at(-1)).toMatch(new RegExp(`^_Omitted to fit the budget of ${budget} tokens: `));

    const minimal = ariJson<ContextPack>(repo, "context", "--budget", "1").data;
    expect(minimal.sections.map((section) => section.name)).toEqual(["task", "contract"]);
    expect(minimal.knowledge).toEqual([]);
    expect(minimal.omitted.map((omission) => omission.section)).toEqual([
      "failure",
      "rules",
      "notes",
      "knowledge",
      "journal",
    ]);
  });

  test("prints the same bytes for a done task and never recreates its journal", async () => {
    const id = await activeTask(repo, basicTask("Ship the thing"));
    repo.write("src/done.txt", "done\n");
    await finishActive(repo);
    const journal = join(await stateDirectory(repo.root), "journal", `${id}.jsonl`);

    const first = ari(repo, "context", id);
    const second = ari(repo, "context", id);

    expect(first.exitCode).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(first.stdout).toContain(`# ${id}: Ship the thing`);
    expect(existsSync(journal)).toBe(false);
  });

  test("fails without an active task and rejects a budget that is not a positive whole number", async () => {
    const missing = ari(repo, "context", "--json");
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stdout).error).toMatchObject({
      _tag: "Exit",
      message: "No task is active in this worktree",
    });

    const zero = ari(repo, "context", "--budget", "0");
    expect(zero.exitCode).toBe(2);
    expect(zero.stderr).toContain("--budget must be a positive whole number of tokens");
  });
});

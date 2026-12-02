import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import {
  activeTask,
  basicTask,
  configure,
  doneTask,
  ledgerEntry,
  ledgerIds,
  recordContextIds,
} from "../memory/helpers";

let repo: TestRepo;
let finished: string;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
  finished = await doneTask(repo, "Ship it", "src/done.txt");
  await recordContextIds(repo, finished, ["late-entry"]);
});

afterEach(() => {
  repo.dispose();
});

function journalExists(): boolean {
  return existsSync(join(repo.root, ".git", "ari", "journal", `${finished}.jsonl`));
}

function stop(): ReturnType<typeof ari> {
  return ari(repo, ["hook", "claude", "stop"], { stdin: JSON.stringify({ cwd: repo.root }) });
}

describe("knowledge.sleepOnStop", () => {
  test("is off by default: a stop leaves the journal of a done task alone", async () => {
    const result = await stop();

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(journalExists()).toBe(true);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("runs the pass when the stop is allowed and a done task still has a journal", async () => {
    configure(repo, { sleepOnStop: true });

    const result = await stop();

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(journalExists()).toBe(false);
    const [id = ""] = ledgerIds(repo);
    expect(ledgerEntry(repo, id)).toMatchObject({ kind: "pass", pruned: [{ task: finished }] });
  });

  test("writes nothing while no journal waits and the knowledge fits, so a quiet stop leaves no ledger entry", async () => {
    configure(repo, { sleepOnStop: true });
    await stop();
    const [id = ""] = ledgerIds(repo);

    const result = await stop();

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(ledgerIds(repo)).toEqual([id]);
  });

  test("waits while the stop blocks, and runs once the agent may stop", async () => {
    configure(repo, { sleepOnStop: true });
    await activeTask(repo, basicTask("Keep going", { checks: { works: { run: "test -f src/next.txt" } } }));

    const blocked = await stop();
    expect(JSON.parse(blocked.stdout)).toMatchObject({ decision: "block" });
    expect(journalExists()).toBe(true);
    expect(ledgerIds(repo)).toEqual([]);

    const allowed = await stop();

    expect(allowed).toMatchObject({ exitCode: 0, stdout: "" });
    expect(journalExists()).toBe(false);
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("warns and allows when the pass cannot run, instead of failing the hook", async () => {
    configure(repo, { sleepOnStop: true });
    repo.write(".ari/knowledge/broken.md", "not a knowledge entry\n");

    const result = await stop();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("ari hook skipped stop: the sleep pass at stop failed");
    expect(journalExists()).toBe(true);
  });
});

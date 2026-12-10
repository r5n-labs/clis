import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { record, reviewedTask, reviewerBehaviour } from "../helpers/run";

type DoneResult = { outcome: string; attempts: number; gates: GateResult[] };

const REVIEWER_TIMEOUT_SECONDS = 2;
const MAJOR = '{"severity":"major","file":null,"line":null,"summary":"Broken"}';
const NO_VERDICT: [string, string][] = [
  ["outlives its timeoutSeconds", "sleep 10"],
  ["exits 3", "exit 3"],
  ["prints nothing", "true"],
  ["prints prose", "echo 'The change looks fine to me.'"],
  ["answers fail with a question", `echo '{"verdict":"fail","question":"Why?","findings":[]}'`],
  ["writes a file in its copy", `echo stray > stray.txt; echo '{"verdict":"pass","findings":[]}'`],
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function startedReview(): Promise<string> {
  const { id } = await reviewedTask(repo, { reviewer: { timeoutSeconds: REVIEWER_TIMEOUT_SECONDS } });
  repo.write("src/feature.txt", "done\n");
  return id;
}

async function done(): Promise<{ exitCode: number; result: DoneResult }> {
  const finished = await ari(repo, ["done", "--json"]);
  return { exitCode: finished.exitCode, result: JSON.parse(finished.stdout) as DoneResult };
}

function review(result: DoneResult): GateResult {
  const found = result.gates.find((gate) => gate.gate === "review");
  if (found === undefined) throw new Error("the stage has no review gate");
  return found;
}

describe("a review agent that gives no verdict", () => {
  test.each(NO_VERDICT)("records nothing and spends no attempt when the reviewer %s", async (_name, script) => {
    const id = await startedReview();
    reviewerBehaviour(repo, script);
    const before = repo.read(`.ari/tasks/${id}.json`);

    const { exitCode, result } = await done();
    const text = await ari(repo, ["done"]);

    expect(exitCode).toBe(1);
    expect(result).toMatchObject({ attempts: 0, outcome: "unavailable" });
    expect(review(result)).toMatchObject({ ok: false, summary: "the review agent critic gave no verdict" });
    const problems = review(result).details.join("; ");
    expect(problems.length).toBeGreaterThan(0);
    expect(text.exitCode).toBe(1);
    expect(text.stdout.trimEnd()).toEndWith(
      `No agent gave a verdict: ${problems}. Nothing was recorded and no attempt was spent. Run 'ari done' again later.`,
    );
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
  });

  test("still spends an attempt when a contract check fails beside it", async () => {
    const id = await startedReview();
    reviewerBehaviour(repo, "true");
    rmSync(join(repo.root, "src/feature.txt"));

    const { exitCode, result } = await done();

    expect(exitCode).toBe(1);
    expect(result).toMatchObject({ attempts: 1, outcome: "failed" });
    expect(review(result).summary).toBe("the review agent critic gave no verdict");
    expect(record(repo, id).attempts).toBe(1);
  });
});

describe("a review agent that gives a verdict", () => {
  test.each([
    ["a fail verdict", `echo '{"verdict":"fail","findings":[${MAJOR}]}'`],
    ["a pass verdict with a major finding", `echo '{"verdict":"pass","findings":[${MAJOR}]}'`],
  ])("fails the change with %s and spends an attempt", async (_name, script) => {
    const id = await startedReview();
    reviewerBehaviour(repo, script);

    const { exitCode, result } = await done();

    expect(exitCode).toBe(1);
    expect(result).toMatchObject({ attempts: 1, outcome: "failed" });
    expect(review(result).summary).toBe("the review agent critic failed the change");
    expect(record(repo, id).attempts).toBe(1);
  });
});

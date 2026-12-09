import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, record, reviewedTask, reviewerBehaviour, type StandIn } from "../helpers/run";

type Gated = { outcome?: string; attempts?: number; gates: GateResult[] };

const FAIL = `echo '{"verdict":"fail","findings":[{"severity":"major","file":null,"line":null,"summary":"Too terse"}]}'`;
const STANDS = /^the tree has not changed since the review at (.+); that verdict stands$/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function failedReview(options: { timeoutSeconds?: number } = {}): Promise<{ id: string; reviewer: StandIn }> {
  const started = await reviewedTask(repo, { attempts: 5, reviewer: options });
  repo.write("src/feature.txt", "done\n");
  reviewerBehaviour(repo, FAIL);
  return started;
}

async function json(args: string[]): Promise<{ exitCode: number; result: Gated }> {
  const finished = await ari(repo, [...args, "--json"]);
  return { exitCode: finished.exitCode, result: JSON.parse(finished.stdout) as Gated };
}

function review(result: Gated): GateResult {
  const found = result.gates.find((gate) => gate.gate === "review");
  if (found === undefined) throw new Error("the stage has no review gate");
  return found;
}

function stands(gate: GateResult): string[] {
  return gate.details.filter((detail) => STANDS.test(detail));
}

describe("a review verdict on an unchanged tree", () => {
  test("stands for ari done and ari check without starting the reviewer again", async () => {
    const { id, reviewer } = await failedReview();
    const first = await json(["done"]);
    expect(first.result).toMatchObject({ attempts: 1, outcome: "failed" });
    const failedAt = (record(repo, id).lastFailure as { at: string }).at;

    const second = await json(["done"]);
    const checked = await json(["check"]);

    expect(reviewer.prompts()).toHaveLength(1);
    expect(second.exitCode).toBe(1);
    expect(second.result).toMatchObject({ attempts: 2, outcome: "failed" });
    for (const result of [second.result, checked.result]) {
      expect(review(result).summary).toBe("the review agent critic failed the change");
      expect(stands(review(result))).toEqual([
        `the tree has not changed since the review at ${failedAt}; that verdict stands`,
      ]);
      expect(review(result).details.filter((detail) => !STANDS.test(detail))).toEqual(review(first.result).details);
    }
    expect(record(repo, id).attempts).toBe(2);
  });

  test("runs the reviewer again after a change in the scope", async () => {
    const { reviewer } = await failedReview();
    await json(["done"]);
    repo.write("src/feature.txt", "done better\n");

    await json(["done"]);

    expect(reviewer.prompts()).toHaveLength(2);
  });

  test("runs the reviewer again after its command changed", async () => {
    const { reviewer } = await failedReview();
    await json(["done"]);
    editConfig(repo, (config) => {
      const agents = config.agents as Record<string, { command: string[] }>;
      const critic = agents.critic;
      if (critic !== undefined) critic.command = [...critic.command, "--strict"];
    });

    const checked = await json(["check"]);

    expect(reviewer.prompts()).toHaveLength(2);
    expect(stands(review(checked.result))).toEqual([]);
  });

  test("runs the reviewer again, with the question and the answer, after a person answered a block", async () => {
    const { id, reviewer } = await failedReview();
    await json(["done"]);
    await expectOk(repo, ["task", id, "--block", "Is the finding acceptable?"]);
    await expectOk(repo, ["approve", id, "--answer", "Yes, keep it"]);

    await json(["done"]);

    const prompts = reviewer.prompts();
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("## People's answers");
    expect(prompts[1]).toContain("> Is the finding acceptable?");
    expect(prompts[1]).toContain("> Yes, keep it");
  });

  test("never reuses a result without a verdict", async () => {
    const { reviewer } = await failedReview({ timeoutSeconds: 1 });
    reviewerBehaviour(repo, "sleep 10");
    rmSync(join(repo.root, "src/feature.txt"));

    const first = await json(["done"]);
    expect(first.result.outcome).toBe("failed");
    expect(review(first.result).summary).toBe("the review agent critic gave no verdict");
    await json(["done"]);

    expect(reviewer.prompts()).toHaveLength(2);
  });

  test("ari review always starts the reviewer", async () => {
    const { reviewer } = await failedReview();
    await json(["done"]);

    expect((await ari(repo, ["review", "--json"])).exitCode).toBe(1);
    expect((await ari(repo, ["review", "--json"])).exitCode).toBe(1);

    expect(reviewer.prompts()).toHaveLength(3);
  });
});

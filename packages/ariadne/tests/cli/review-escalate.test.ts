import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { GateResult } from "../../src/domain/types";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  featureWriter,
  record,
  reviewedTask,
  reviewerBehaviour,
  runTask,
  type StandIn,
  standInAgent,
} from "../helpers/run";

type DoneResult = { outcome: string; attempts: number; gates: GateResult[] };
type History = { type: string; by: string | null; detail: string | null }[];

const ESCALATE = `echo '{"verdict":"escalate","question":"Which API?","findings":[]}'`;
const QUESTION = "The reviewer asks: Which API?";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function escalatingReview(write = true): Promise<{ id: string; reviewer: StandIn }> {
  const started = await reviewedTask(repo);
  if (write) repo.write("src/feature.txt", "done\n");
  reviewerBehaviour(repo, ESCALATE);
  return started;
}

async function done(): Promise<{ exitCode: number; result: DoneResult }> {
  const finished = await ari(repo, ["done", "--json"]);
  return { exitCode: finished.exitCode, result: JSON.parse(finished.stdout) as DoneResult };
}

describe("a reviewer that asks a person to decide", () => {
  test("blocks the task with its question without spending an attempt", async () => {
    const { id } = await escalatingReview();

    const { exitCode, result } = await done();

    expect(exitCode).toBe(1);
    expect(result).toMatchObject({ attempts: 0, outcome: "blocked" });
    const blocked = record(repo, id);
    expect(blocked).toMatchObject({ attempts: 0, question: QUESTION, status: "blocked" });
    expect((blocked.history as History).at(-1)).toMatchObject({
      by: "review:critic",
      detail: QUESTION,
      type: "blocked",
    });
  });

  test("names the question and the answer command in the text output", async () => {
    const { id } = await escalatingReview();

    const text = await ari(repo, ["done"]);

    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain(QUESTION);
    expect(text.stdout).toContain(`ari approve ${id} --answer`);
  });

  test("ari review prints the escalation and its question", async () => {
    await escalatingReview();

    const reviewed = await ari(repo, ["review", "--json"]);

    expect(reviewed.exitCode).toBe(1);
    expect(JSON.parse(reviewed.stdout)).toMatchObject({ ok: false, question: "Which API?", verdict: "escalate" });
  });

  test("ends ari run blocked after the one turn that the reviewer escalated", async () => {
    const agent = standInAgent(repo, featureWriter());
    const { id } = await escalatingReview(false);
    await repo.commitAll("agent");

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ outcome: "blocked", reason: QUESTION, waitsFor: null });
    expect(report.turns).toEqual([expect.objectContaining({ outcome: "blocked", settled: true })]);
    expect(agent.prompts()).toHaveLength(1);
  });

  test.each([
    ["without a question", `echo '{"verdict":"escalate","findings":[]}'`],
    ["with an empty question", `echo '{"verdict":"escalate","question":"  ","findings":[]}'`],
  ])("gives no verdict when it escalates %s", async (_name, script) => {
    const { id } = await escalatingReview();
    reviewerBehaviour(repo, script);

    const { result } = await done();

    expect(result).toMatchObject({ attempts: 0, outcome: "unavailable" });
    expect(record(repo, id).status).toBe("active");
  });

  test("still fails the change when a contract check fails beside the escalation", async () => {
    const { id } = await escalatingReview();
    rmSync(join(repo.root, "src/feature.txt"));

    const { result } = await done();

    expect(result).toMatchObject({ attempts: 1, outcome: "failed" });
    expect(record(repo, id)).toMatchObject({ attempts: 1, status: "active" });
  });

  test("gives the next reviewer the question and the person's answer", async () => {
    const { id, reviewer } = await escalatingReview();
    await done();
    await expectOk(repo, ["approve", id, "--answer", "Use the v2 API"]);
    reviewerBehaviour(repo, `echo '{"verdict":"pass","findings":[]}'`);

    const { result } = await done();

    expect(result.outcome).toBe("done");
    const prompt = reviewer.prompts().at(-1) ?? "";
    expect(prompt).toContain(`> ${QUESTION}`);
    expect(prompt).toContain("> Use the v2 API");
  });
});

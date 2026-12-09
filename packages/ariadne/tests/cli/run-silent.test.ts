import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import {
  editConfig,
  featureContract,
  featureTask,
  featureWriter,
  PASS_VERDICT,
  record,
  reviewedTask,
  reviewerBehaviour,
  runTask,
  setRun,
  standInAgent,
} from "../helpers/run";

const ONE_RETRY = { retries: 1, retryDelaySeconds: 0, turnTimeoutSeconds: 1 };
const LONG_TURN_SECONDS = 5;
const OWN_TIMEOUT_SECONDS = 30;
const ESCALATE = `echo '{"verdict":"escalate","question":"Which API?","findings":[]}'`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function pidsIn(path: string): number[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .filter((line) => line.length > 0)
    .map(Number);
}

async function startedTask(script: string): Promise<{ id: string; prompts: () => string[]; before: string }> {
  const agent = standInAgent(repo, script);
  setRun(repo, ONE_RETRY);
  await repo.commitAll("agent");
  const id = await featureTask(repo, featureContract({ budget: { attempts: 3 }, pack: "basic" }), { start: true });
  return { before: repo.read(`.ari/tasks/${id}.json`), id, prompts: agent.prompts };
}

describe("an agent that gives no result", () => {
  test("is stopped at the turn limit with its group, retried once, and ends the run unavailable", async () => {
    const pids = join(repo.parent, "pids");
    const { before, id, prompts } = await startedTask(
      `sleep 60 & echo $! >> '${pids}'; echo $$ >> '${pids}'; sleep 60`,
    );

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(prompts()).toHaveLength(2);
    expect(prompts()[0]).not.toContain("The previous turn ended without a result");
    expect(prompts()[1]).toContain(
      "The previous turn ended without a result: the agent fake did not finish within 1 seconds. Nothing was recorded.",
    );
    expect(report.outcome).toBe("unavailable");
    expect(report.reason).toContain("did not finish within 1 seconds");
    expect(report.turns).toHaveLength(2);
    for (const turn of report.turns) {
      expect(turn).toMatchObject({ ended: "timed-out", outcome: "silent", settled: false, timedOut: true });
    }
    expect(pidsIn(pids)).toHaveLength(4);
    for (const pid of pidsIn(pids)) expect(alive(pid)).toBe(false);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
  });

  test("that exits 2 without changing a file is retried once and ends the run unavailable", async () => {
    const { before, id, prompts } = await startedTask("exit 2");

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(prompts()).toHaveLength(2);
    expect(prompts()[1]).toContain(
      "The previous turn ended without a result: the agent fake exited with 2 and changed nothing. Nothing was recorded.",
    );
    expect(report.outcome).toBe("unavailable");
    expect(report.reason).toContain("exited with 2 and changed nothing");
    expect(report.turns).toEqual([
      expect.objectContaining({ agentExitCode: 2, ended: "exited", outcome: "silent", settled: false }),
      expect.objectContaining({ agentExitCode: 2, ended: "exited", outcome: "silent", settled: false }),
    ]);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
  });
});

describe("an agent that leaves work behind", () => {
  test("that exits 2 after changing a file in the scope is settled and spends an attempt", async () => {
    const { id } = await startedTask(
      `if [ -e src/partial.txt ]; then ${featureWriter()}; else mkdir -p src && echo half > src/partial.txt; exit 2; fi`,
    );

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.outcome).toBe("done");
    expect(report.turns[0]).toMatchObject({ ended: "exited", outcome: "failed", settled: true });
    expect(record(repo, id)).toMatchObject({ attempts: 1, status: "done" });
  });

  test("that writes the work and then outlives its limit advances the stage", async () => {
    const { id } = await startedTask(`${featureWriter()}; sleep 60`);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.turns).toEqual([expect.objectContaining({ ended: "timed-out", outcome: "done", settled: true })]);
    expect(record(repo, id)).toMatchObject({ attempts: 0, status: "done" });
  });

  test("that exits 0 leaves no process of its group behind", async () => {
    const pid = join(repo.parent, "child.pid");
    const { id } = await startedTask(`sleep 60 > /dev/null 2>&1 & echo $! > '${pid}'; ${featureWriter()}`);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.turns).toEqual([expect.objectContaining({ ended: "finished", outcome: "done" })]);
    expect(pidsIn(pid)).toHaveLength(1);
    for (const child of pidsIn(pid)) expect(alive(child)).toBe(false);
  });

  test("an agent's own timeoutSeconds wins over run.turnTimeoutSeconds", async () => {
    const { id } = await startedTask(`sleep 3; ${featureWriter()}`);
    editConfig(repo, (config) => {
      const agents = config.agents as Record<string, Record<string, unknown>>;
      agents.fake = { ...agents.fake, timeoutSeconds: OWN_TIMEOUT_SECONDS };
    });

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.turns).toEqual([expect.objectContaining({ ended: "finished", outcome: "done", timedOut: false })]);
  });
});

describe("a reviewer during an unattended run", () => {
  test("that prints nothing is asked again without an agent turn, then the run ends unavailable", async () => {
    standInAgent(repo, featureWriter());
    setRun(repo, ONE_RETRY);
    const { id, reviewer } = await reviewedTask(repo);
    reviewerBehaviour(repo, "true");
    const before = repo.read(`.ari/tasks/${id}.json`);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report.outcome).toBe("unavailable");
    expect(report.reason).toStartWith("No agent gave a verdict: ");
    expect(report.turns).toEqual([expect.objectContaining({ outcome: "unavailable" })]);
    expect(report.settles).toEqual([expect.objectContaining({ outcome: "unavailable" })]);
    expect(reviewer.prompts()).toHaveLength(2);
    expect(repo.read(`.ari/tasks/${id}.json`)).toBe(before);
  });

  test("that escalates after the agent outlived its limit ends the run blocked with the question", async () => {
    const agent = standInAgent(repo, `${featureWriter()}; sleep 60`);
    setRun(repo, ONE_RETRY);
    const { id } = await reviewedTask(repo);
    reviewerBehaviour(repo, ESCALATE);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ outcome: "blocked", reason: "The reviewer asks: Which API?" });
    expect(report.turns).toEqual([expect.objectContaining({ ended: "timed-out", outcome: "blocked", settled: true })]);
    expect(agent.prompts()).toHaveLength(1);
  });

  test("started by the agent's own ari done is stopped with its copy when the turn is cut off", async () => {
    const pid = join(repo.parent, "reviewer.pid");
    const marker = join(repo.parent, "reviewer-hung");
    standInAgent(repo, `${featureWriter()}; ari done > /dev/null 2>&1; sleep 60`, {
      extra: { env: ["ARI_TRUST_CONFIG"] },
    });
    setRun(repo, { ...ONE_RETRY, turnTimeoutSeconds: LONG_TURN_SECONDS });
    const { id } = await reviewedTask(repo);
    reviewerBehaviour(
      repo,
      `if [ ! -e '${marker}' ]; then touch '${marker}'; trap '' TERM; echo $$ > '${pid}'; sleep 60; fi; echo '${PASS_VERDICT}'`,
    );

    const { report } = await runTask(repo, ["--task", id]);

    expect(report.outcome).toBe("done");
    expect(report.turns).toEqual([expect.objectContaining({ ended: "timed-out", outcome: "done" })]);
    expect(pidsIn(pid)).toHaveLength(1);
    for (const reviewer of pidsIn(pid)) expect(alive(reviewer)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
  });
});

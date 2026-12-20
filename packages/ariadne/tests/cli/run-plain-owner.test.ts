import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import type { RunReport } from "../helpers/run";
import { basicContract, type ErrorDocument, type QueueAgent, queueAgent, readyTasks } from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const SIGKILL = 9;
const INTERRUPTED_LINE = "The previous turn of this stage was interrupted before ari checked it";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function fixture(name: string): string {
  return join(repo.parent, name);
}

function agentsStarted(): number {
  return existsSync(fixture("agents")) ? readdirSync(fixture("agents")).length : 0;
}

function firstLeader(): number {
  const [leader = ""] = readdirSync(fixture("agents"));
  return Number(leader);
}

function ownerFile(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(repo.root, ".git", "ari", "run-owner.json"), "utf8")) as Record<string, unknown>;
}

async function waitingTask(member = ""): Promise<QueueAgent> {
  const agents = fixture("agents");
  const release = fixture("release");
  const overlap = fixture("overlap");
  const agent = queueAgent(
    repo,
    [
      `mkdir -p '${agents}'`,
      `for other in '${agents}'/*; do [ -e "$other" ] && kill -0 "$(cat "$other")" 2>/dev/null && : > '${overlap}'; done`,
      `echo $$ > '${agents}'/$$`,
      member,
      `until [ -e '${release}' ]; do sleep 0.1; done`,
      "mkdir -p a && echo done > a/file.txt",
    ]
      .filter((line) => line.length > 0)
      .join("; "),
  );
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
  return agent;
}

async function orphanedRun(): Promise<number> {
  const first = spawnAri(repo, ["run", "--json"]);
  await waitFor(() => agentsStarted() === 1, "the first agent");
  await waitFor(() => ownerFile().agent !== null, "the owner file to name the agent group");
  first.kill(SIGKILL);
  await first.exited;
  return firstLeader();
}

describe("a plain ari run in a checkout", () => {
  test("refuses a second plain run while the first one lives, and starts no agent for it", async () => {
    await waitingTask();
    const first = spawnAri(repo, ["run", "--json"]);
    await waitFor(() => agentsStarted() === 1, "the first agent");

    const second = await ari(repo, ["run", "--json"]);

    expect(second.exitCode).toBe(1);
    const refusal = (JSON.parse(second.stdout) as ErrorDocument).error;
    expect(refusal._tag).toBe("RunInProgress");
    expect(refusal.message).toContain(`pid ${first.pid}`);
    expect(agentsStarted()).toBe(1);

    writeFileSync(fixture("release"), "");
    expect(await first.exited).toBe(0);
    const report = JSON.parse(await new Response(first.stdout).text()) as RunReport;
    expect(report.outcome).toBe("done");
    expect(agentsStarted()).toBe(1);
    expect(existsSync(join(repo.root, ".git", "ari", "run-owner.json"))).toBe(false);
  });

  test("records the agent group of the turn that runs in its owner file", async () => {
    await waitingTask();
    const first = spawnAri(repo, ["run", "--json"]);
    await waitFor(() => agentsStarted() === 1, "the first agent");
    await waitFor(() => ownerFile().agent !== null, "the owner file to name the agent group");

    expect(ownerFile().agent).toMatchObject({ pgid: firstLeader(), pid: firstLeader() });

    writeFileSync(fixture("release"), "");
    expect(await first.exited).toBe(0);
  });

  test("stops the agent of a plain run that died before it takes the checkout over", async () => {
    const agent = await waitingTask();
    const leader = await orphanedRun();
    expect(alive(leader)).toBe(true);

    const next = spawnAri(repo, ["run", "--json"]);
    await waitFor(() => agentsStarted() === 2, "the second agent");
    writeFileSync(fixture("release"), "");

    expect(await next.exited).toBe(0);
    expect((JSON.parse(await new Response(next.stdout).text()) as RunReport).outcome).toBe("done");
    expect(alive(leader)).toBe(false);
    expect(existsSync(fixture("overlap"))).toBe(false);
    expect(agent.prompts()[1]).toContain(INTERRUPTED_LINE);
  });

  test("refuses to take the checkout over while the dead run's agent group still has members", async () => {
    const member = fixture("member");
    await waitingTask(`(until [ -e '${fixture("release")}' ]; do sleep 0.1; done) & echo $! > '${member}'`);
    const leader = await orphanedRun();
    await waitFor(() => existsSync(member), "the agent's member process");
    process.kill(leader, SIGKILL);
    await waitFor(() => !alive(leader), "the agent's leader to end");

    const refused = await ari(repo, ["run", "--json"]);

    expect(refused.exitCode).toBe(1);
    const refusal = (JSON.parse(refused.stdout) as ErrorDocument).error;
    expect(refusal._tag).toBe("RunInProgress");
    expect(refusal.message).toContain(`agent group ${leader}`);
    expect(agentsStarted()).toBe(1);
    process.kill(-leader, SIGKILL);
  });
});

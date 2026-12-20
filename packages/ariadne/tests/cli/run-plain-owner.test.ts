import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import type { RunReport } from "../helpers/run";
import { basicContract, type ErrorDocument, queueAgent, readyTasks } from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const SIGKILL = 9;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function fixture(name: string): string {
  return join(repo.parent, name);
}

function agentsStarted(): number {
  return existsSync(fixture("agents")) ? readdirSync(fixture("agents")).length : 0;
}

async function waitingTask(): Promise<void> {
  const agents = fixture("agents");
  const release = fixture("release");
  queueAgent(
    repo,
    `mkdir -p '${agents}'; echo $$ > '${agents}'/$$; until [ -e '${release}' ]; do sleep 0.1; done; mkdir -p a && echo done > a/file.txt`,
  );
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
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

  test("takes the checkout over from a plain run that died", async () => {
    await waitingTask();
    const first = spawnAri(repo, ["run", "--json"]);
    await waitFor(() => agentsStarted() === 1, "the first agent");
    first.kill(SIGKILL);
    await first.exited;
    const [leader = ""] = readdirSync(fixture("agents"));
    process.kill(-Number(readFileSync(join(fixture("agents"), leader), "utf8").trim()), SIGKILL);
    await waitFor(() => !alive(Number(leader)), "the orphaned agent to end");
    writeFileSync(fixture("release"), "");

    const next = await ari(repo, ["run", "--json"]);

    expect(next.exitCode).toBe(0);
    expect((JSON.parse(next.stdout) as RunReport).outcome).toBe("done");
    expect(agentsStarted()).toBe(2);
  });
});

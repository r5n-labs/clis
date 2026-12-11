import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import { spawnAri, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive, hasLine } from "../helpers/process";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));
const ATTEMPTS = 10;

test("a SIGTERM that arrives as the agent starts still stops it and exits 143", async () => {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const started = join(repo.parent, `started-${attempt}`);
    const agent = `kill -TERM "$PPID"; sleep 60 & echo "$!" > '${started}'; wait`;
    repo.write(".ari/config.json", JSON.stringify({ agents: { fake: { command: ["sh", "-c", agent, "{prompt}"] } } }));
    await repo.commitAll(`agent ${attempt}`);
    if (attempt === 0) {
      await startedTask(repo, {
        checks: { works: { run: "true" } },
        criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
        scope: ["src/**"],
        title: "Interrupt the agent as it starts",
      });
    }
    const run = spawnAri(repo, ["run", "--agent", "fake"]);
    await run.exited;

    const stderr = await new Response(run.stderr).text();
    expect({ attempt, exitCode: run.exitCode, signal: run.signalCode, stderr }).toMatchObject({
      attempt,
      exitCode: 143,
    });
    if (hasLine(started)) {
      const sleeper = Number(readFileSync(started, "utf8"));
      await until(() => !alive(sleeper), "the agent's background process to exit");
    }
    expect(repo.read("src/app.txt")).toBe("v1\n");
  }
});

import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "@r5n/cli-core/testing";
import { expectOk, spawnAri, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive, hasLine } from "../helpers/process";
import { regressionProbe } from "../helpers/tasks";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

test.each<[NodeJS.Signals, number]>([
  ["SIGINT", 130],
  ["SIGTERM", 143],
])("%s during the regression gate stops the check and removes the base worktree", async (signal, exitCode) => {
  const started = join(repo.parent, "started");
  const probe = `case "$PWD" in *ari-base-*) echo "$$ $PWD" > '${started}'; sleep 60;; esac; exit 1`;
  await startedTask(repo, regressionProbe("Interrupt the regression gate", probe));
  await expectOk(repo, ["done"]);
  const done = spawnAri(repo, ["done"]);
  await until(() => hasLine(started), "the started line");
  const [pid = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");

  done.kill(signal);
  await done.exited;

  expect(done.exitCode).toBe(exitCode);
  await until(() => !alive(Number(pid)), "the check to exit");
  expect(existsSync(directory)).toBe(false);
  expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
});

test("SIGTERM during 'ari run' stops the agent with its processes and records nothing", async () => {
  const started = join(repo.parent, "started");
  const agent = `sleep 60 & echo "$$ $!" > '${started}'; wait; echo late > src/app.txt`;
  repo.write(".ari/config.json", JSON.stringify({ agents: { fake: { command: ["sh", "-c", agent, "{prompt}"] } } }));
  await repo.commitAll("agent");
  const id = await startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["src/**"],
    title: "Interrupt the agent",
  });
  const record = repo.read(`.ari/tasks/${id}.json`);
  const run = spawnAri(repo, ["run", "--agent", "fake"]);
  await until(() => hasLine(started), "the started line");
  const pids = readFileSync(started, "utf8").trim().split(" ").map(Number);

  run.kill("SIGTERM");
  await run.exited;

  const stderr = await new Response(run.stderr).text();
  expect({ exitCode: run.exitCode, signal: run.signalCode, stderr }).toMatchObject({ exitCode: 143 });
  await until(() => !pids.some(alive), "the agent processes to exit");
  expect(repo.read("src/app.txt")).toBe("v1\n");
  expect(repo.read(`.ari/tasks/${id}.json`)).toBe(record);
});

test.each([
  ["absolute", "false"],
  ["relative", "true"],
])("SIGINT during 'ari review' with %s worktree links stops the reviewer and removes its copy", async (_, relative) => {
  const started = join(repo.parent, "started");
  const reviewer = `sleep 60 & echo "$$ $! $PWD" > '${started}'; wait`;
  const config = { agents: { judge: { command: ["sh", "-c", reviewer, "{prompt}"], roles: ["review"] } } };
  repo.write(".ari/config.json", JSON.stringify(config));
  await repo.commitAll("reviewer");
  await repo.git("config", "worktree.useRelativePaths", relative);
  await startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["src/**"],
    title: "Interrupt the reviewer",
  });
  const review = spawnAri(repo, ["review", "--agent", "judge"]);
  await until(() => hasLine(started), "the started line");
  const [shell = "", sleeper = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");

  review.kill("SIGINT");
  await review.exited;

  expect(review.exitCode).toBe(130);
  await until(() => !alive(Number(shell)) && !alive(Number(sleeper)), "the reviewer processes to exit");
  expect(directory).toContain("ari-base-");
  expect(existsSync(directory)).toBe(false);
  expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
});

test("SIGTERM while git hashes the working tree removes the temporary index", async () => {
  const started = join(repo.parent, "started");
  const temporary = join(repo.parent, "temporary");
  const indexes = (): string[] => readdirSync(temporary).filter((name) => name.startsWith("ari-index-"));
  mkdirSync(temporary);
  await startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["src/**"],
    title: "Interrupt the tree hash",
  });
  repo.write(".git/info/attributes", "src/app.txt filter=slow\n");
  await repo.git("config", "filter.slow.clean", `echo > '${started}'; while test -e '${started}'; do sleep 0.1; done`);
  const done = spawnAri(repo, ["done"], { env: { TMPDIR: temporary } });
  await until(() => hasLine(started), "the started line");
  expect(indexes()).toHaveLength(1);

  done.kill("SIGTERM");
  await done.exited;

  expect(done.exitCode).toBe(143);
  expect(indexes()).toEqual([]);
});

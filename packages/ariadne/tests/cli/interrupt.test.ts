import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CLI_ENTRY, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

const POLL_MS = 20;
const REAP_WAIT_MS = 5000;

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function spawnAri(args: readonly string[], env: Record<string, string> = {}): Bun.Subprocess {
  return Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    cwd: repo.root,
    env: { ...cliEnv(repo), ...env },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
}

function hasLine(path: string): boolean {
  return existsSync(path) && readFileSync(path, "utf8").endsWith("\n");
}

async function within(condition: () => boolean): Promise<boolean> {
  const deadline = performance.now() + REAP_WAIT_MS;
  while (!condition() && performance.now() < deadline) await Bun.sleep(POLL_MS);
  return condition();
}

test.each<[NodeJS.Signals, number]>([
  ["SIGINT", 130],
  ["SIGTERM", 143],
])("%s during the regression gate stops the check and removes the base worktree", async (signal, exitCode) => {
  const started = join(repo.parent, "started");
  await startedTask(repo, {
    checks: {
      probe: {
        expect: "regression",
        run: `case "$PWD" in *ari-base-*) echo "$$ $PWD" > '${started}'; sleep 60;; esac; exit 1`,
      },
    },
    criteria: [{ checks: ["probe"], id: "AC-1", text: "The bug stays fixed" }],
    pack: "bugfix",
    scope: ["src/**"],
    title: "Interrupt the regression gate",
  });
  await expectOk(repo, ["done"]);
  const done = spawnAri(["done"]);
  expect(await within(() => hasLine(started))).toBe(true);
  const [pid = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");

  done.kill(signal);
  await done.exited;

  expect(done.exitCode).toBe(exitCode);
  expect(await within(() => !alive(Number(pid)))).toBe(true);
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
  const run = spawnAri(["run", "--agent", "fake"]);
  expect(await within(() => hasLine(started))).toBe(true);
  const pids = readFileSync(started, "utf8").trim().split(" ").map(Number);

  run.kill("SIGTERM");
  await run.exited;

  expect(run.exitCode).toBe(143);
  expect(await within(() => !pids.some(alive))).toBe(true);
  expect(repo.read("src/app.txt")).toBe("v1\n");
  expect(repo.read(`.ari/tasks/${id}.json`)).toBe(record);
});

test("SIGINT during 'ari review' stops the reviewer and removes its copy of the repository", async () => {
  const started = join(repo.parent, "started");
  const reviewer = `sleep 60 & echo "$$ $! $PWD" > '${started}'; wait`;
  const config = { agents: { judge: { command: ["sh", "-c", reviewer, "{prompt}"], roles: ["review"] } } };
  repo.write(".ari/config.json", JSON.stringify(config));
  await repo.commitAll("reviewer");
  await startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["src/**"],
    title: "Interrupt the reviewer",
  });
  const review = spawnAri(["review", "--agent", "judge"]);
  expect(await within(() => hasLine(started))).toBe(true);
  const [shell = "", sleeper = "", directory = ""] = readFileSync(started, "utf8").trim().split(" ");

  review.kill("SIGINT");
  await review.exited;

  expect(review.exitCode).toBe(130);
  expect(await within(() => !alive(Number(shell)) && !alive(Number(sleeper)))).toBe(true);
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
  const done = spawnAri(["done"], { TMPDIR: temporary });
  expect(await within(() => hasLine(started))).toBe(true);
  expect(indexes()).toHaveLength(1);

  done.kill("SIGTERM");
  await done.exited;

  expect(done.exitCode).toBe(143);
  expect(indexes()).toEqual([]);
});

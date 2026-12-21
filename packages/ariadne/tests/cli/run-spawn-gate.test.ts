import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  type QueueAgent,
  queueAgent,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import { PAUSE_SECONDS, waitFor } from "../helpers/workers";

const EXECUTABLE_MODE = 0o755;
const MS_PER_SECOND = 1000;
const ONE_RETRY = { retries: 1, retryDelaySeconds: 0 };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

type Held = { env: Record<string, string>; lock: string; fired: string };
type Blocked = { run: ReturnType<typeof spawnAri>; child: number; held: Held };

function holdLeaseAtTurnStart(id: string): Held {
  const directory = join(repo.parent, "git-shim");
  const fired = join(repo.parent, "lease-held");
  const lock = join(runDirectory(repo), "locks", "tasks", `${id}.lock`);
  const real = Bun.which("git") ?? "git";
  mkdirSync(directory, { recursive: true });
  const script = [
    "#!/bin/sh",
    `case "$*" in *'rm --cached'*'.ari/tasks/*.json'*) if [ ! -e '${fired}' ]; then : > '${fired}'; mkdir -p '${join(lock, "..")}'; printf '%s' ${process.pid} > '${lock}'; fi ;; esac`,
    `exec '${real}' "$@"`,
    "",
  ].join("\n");
  writeFileSync(join(directory, "git"), script);
  chmodSync(join(directory, "git"), EXECUTABLE_MODE);
  return { env: { PATH: `${directory}:${process.env.PATH ?? ""}` }, fired, lock };
}

function agentChild(parent: number, agent: QueueAgent): number | null {
  const listed = Bun.spawnSync(["ps", "-A", "-ww", "-o", "pid=,ppid=,args="]).stdout.toString();
  for (const line of listed.split("\n")) {
    const [pid = "", ppid = "", ...args] = line.trim().split(/\s+/);
    if (Number(ppid) === parent && args.join(" ").includes(agent.log)) return Number(pid);
  }
  return null;
}

function ended(pid: number): boolean {
  const state = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)])
    .stdout.toString()
    .trim();
  return state.length === 0 || state.startsWith("Z");
}

async function oneTask(script: string, run: Record<string, number> = {}): Promise<QueueAgent> {
  const agent = queueAgent(repo, script);
  editConfig(repo, (config) => {
    config.run = { ...((config.run as Record<string, unknown> | undefined) ?? {}), ...run };
  });
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
  return agent;
}

async function blockedInSpawn(agent: QueueAgent): Promise<Blocked> {
  const held = holdLeaseAtTurnStart("a");
  const run = spawnAri(repo, ["run", "--all", "--json"], { env: held.env });
  const found: { child: number | null } = { child: null };
  await waitFor(() => {
    found.child = agentChild(run.pid, agent);
    return found.child !== null || agent.turns().length > 0;
  }, "the agent process of the run");
  expect(existsSync(held.fired)).toBe(true);
  expect(agent.turns()).toHaveLength(0);
  return { child: found.child ?? 0, held, run };
}

function oddAgent(program: string, body: string): string {
  const ran = join(repo.parent, "odd-agent-ran");
  writeFileSync(program, `${body}: > '${ran}'\nid=$(basename "$PWD"); ${WRITE_OWN_FILE}\n`);
  chmodSync(program, EXECUTABLE_MODE);
  editConfig(repo, (config) => {
    config.agents = { odd: { command: [program, "{prompt}"] } };
    config.routing = { default: "odd" };
  });
  return ran;
}

describe("a task agent under a lease", () => {
  test("never starts its program when the run dies before the lease names its group", async () => {
    const agent = await oneTask(WRITE_OWN_FILE);
    const { child, held, run } = await blockedInSpawn(agent);

    run.kill("SIGKILL");
    await run.exited;
    rmSync(held.lock, { force: true });
    await waitFor(() => !alive(child), "the gated agent process to end");
    await Bun.sleep(PAUSE_SECONDS * MS_PER_SECOND);
    expect(agent.turns()).toHaveLength(0);

    const next = await runAll(repo);

    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(agent.turns()).toHaveLength(1);
  });

  test("makes a turn whose gate closed before the lease named its group a fault that the run retries", async () => {
    const agent = await oneTask(WRITE_OWN_FILE, ONE_RETRY);
    const { child, held, run } = await blockedInSpawn(agent);

    process.kill(child, "SIGKILL");
    await waitFor(() => ended(child), "the gated shell to end");
    rmSync(held.lock, { force: true });
    const exitCode = await run.exited;
    const stderr = await new Response(run.stderr).text();

    expect(exitCode).toBe(0);
    expect(stderr).not.toContain("Unhandled");
    expect(agent.turns()).toHaveLength(1);
  });

  test("finds its own group in the lease when its program starts", async () => {
    const lease = join(runDirectory(repo), "tasks", "a.json");
    const unnamed = join(repo.parent, "unnamed");
    await oneTask(`grep -Eq '"pid": ?'"$$"',' '${lease}' || : > '${unnamed}'; ${WRITE_OWN_FILE}`);

    const run = await runAll(repo);

    expect(taskOf(run.report, "a").outcome).toBe("integrated");
    expect(existsSync(unnamed)).toBe(false);
  });

  test("refuses an executable without a shebang as the operating system does, instead of running it as a script", async () => {
    const ran = oddAgent(join(repo.parent, "no-shebang-agent"), "");
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);

    const run = await runAll(repo);

    expect(run.report.reason).toStartWith('Agent "odd" could not start: ');
    expect(taskOf(run.report, "a").outcome).toBe("unavailable");
    expect(existsSync(ran)).toBe(false);
  });

  test("starts a program whose name begins with a dash", async () => {
    const directory = join(repo.parent, "dash-bin");
    mkdirSync(directory, { recursive: true });
    const ran = oddAgent(join(directory, "-agent"), "#!/bin/sh\n");
    editConfig(repo, (config) => {
      config.agents = { odd: { command: ["-agent", "{prompt}"] } };
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);

    const run = await runAll(repo, { env: { PATH: `${directory}:${process.env.PATH ?? ""}` } });

    expect(taskOf(run.report, "a").outcome).toBe("integrated");
    expect(existsSync(ran)).toBe(true);
  });
});

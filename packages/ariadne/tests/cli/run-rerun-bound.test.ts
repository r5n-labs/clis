import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import {
  DRIVER_ENDED_CAUSE,
  DRIVER_STOPPED_CAUSE,
  INTERRUPTED_RUNS_BEFORE_BLOCK,
  SKIPPED_RUNS_BEFORE_BLOCK,
  skippedQuestion,
} from "../../src/services/run-queue/actions";
import { AWAIT_RECORDED_GROUP, waitForRecordedGroup } from "../helpers/agent-group";
import { ari, CLI_ENTRY, cliEnv, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig, NO_RETRIES } from "../helpers/run";
import {
  basicContract,
  gitShim,
  type QueueAgent,
  type QueueReport,
  type QueueTask,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  runDirectory,
  shimmedEnv,
  taskOf,
  WORKTREES,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import type { ContractFields } from "../helpers/tasks";
import { newestReport, waitFor } from "../helpers/workers";

type Attempt = { exitCode: number; report: QueueReport | null };
type Stopped = { exitCode: number; stderr: string };

const SIGKILL = 9;
const SIGINT_EXIT = 130;
const RUN_TIMEOUT_MS = 240_000;
const RUNS = 4;
const STOPPED_RUNS = INTERRUPTED_RUNS_BEFORE_BLOCK + 2;
const LEFTOVER_RUNS = 5;
const OUTLIVE_SECONDS = 30;
const WORKERS = ["--workers", "2"];
const LOCK = '"$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/lock.json"';
const RUN_PID = `$(sed -n 's/.*"pid": *\\([0-9]*\\).*/\\1/p' ${LOCK})`;
const KILL_RUN = `kill -9 ${RUN_PID}`;
const STOP_RUN = `kill ${RUN_PID}`;
const AGENT_KINDS = ["agent-gone", "agent-stopped", "pid-reused"];
const SIGNALS = [
  { code: SIGINT_EXIT, name: "SIGINT" },
  { code: 143, name: "SIGTERM" },
] as const;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function started(turn: number): string {
  return marker(`started.${turn}`);
}

function waiting(): string {
  return `until [ -e '${marker("release")}' ]; do sleep 0.1; done`;
}

function turnScript(steps: readonly string[], rest: string): string {
  const count = marker("turns");
  return [
    `n=$(( $(cat '${count}' 2>/dev/null || echo 0) + 1 )); echo "$n" > '${count}'`,
    `echo $$ > '${marker("leader")}'; : > "${marker("started")}.$n"`,
    'case "$n" in',
    ...steps.map((step, index) => `  ${index + 1}) ${step} ;;`),
    `  *) ${rest} ;;`,
    "esac",
  ].join("\n");
}

async function oneTask(script: string, fields: ContractFields = basicContract("a")): Promise<QueueAgent> {
  const agent = queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(repo, [fields]);
  return agent;
}

async function attempt(args: readonly string[] = []): Promise<Attempt> {
  const result = await ari(repo, ["run", "--all", ...args, "--json"]);
  const report = result.stdout.length === 0 ? null : (JSON.parse(result.stdout) as QueueReport);
  return { exitCode: result.exitCode, report };
}

function agentEntries(report: QueueReport | null, id: string): string[] {
  return (report?.recovered ?? [])
    .filter((entry) => entry.id === id && AGENT_KINDS.includes(entry.kind))
    .map((entry) => entry.kind);
}

function answerAction(id: string): { command: string; cwd: string } {
  return { command: `ari approve ${id} --answer "<answer>"`, cwd: worktreeOf(repo, id) };
}

function boundQuestion(id: string): string {
  return skippedQuestion(id, SKIPPED_RUNS_BEFORE_BLOCK, DRIVER_ENDED_CAUSE, worktreeOf(repo, id));
}

function stoppedQuestion(id: string): string {
  return skippedQuestion(id, INTERRUPTED_RUNS_BEFORE_BLOCK, DRIVER_STOPPED_CAUSE, worktreeOf(repo, id));
}

function leaseKeys(id: string): string[] {
  return Object.keys(readLeaseFile(repo, id));
}

function taskIn(report: QueueReport | null, id: string): QueueTask | undefined {
  return report?.tasks.find((task) => task.id === id);
}

function turnsIn(agent: QueueAgent, id: string): number {
  return agent.turns().filter((turn) => turn.cwd.endsWith(`/${id}`)).length;
}

async function attemptsOnBranch(id: string): Promise<number> {
  return JSON.parse(await repo.git("show", `ari/integration:.ari/tasks/${id}.json`)).attempts;
}

async function vanishedRun(turn: number): Promise<void> {
  const run = spawnAri(repo, ["run", "--all", "--json"]);
  await waitFor(() => existsSync(started(turn)), `turn ${turn}`);
  const group = await waitForRecordedGroup(repo, "a", marker("leader"), [run.pid]);
  run.kill(SIGKILL);
  await run.exited;
  process.kill(-group, SIGKILL);
  await waitFor(() => !alive(group), "the killed agent group");
}

async function interruptedPerson(turn: number): Promise<number | null> {
  return (await stoppedPerson(turn)).exitCode;
}

async function stoppedPerson(turn: number, ready = started(turn)): Promise<Stopped> {
  const person = Bun.spawn([process.execPath, CLI_ENTRY, "run", "--json"], {
    cwd: worktreeOf(repo, "a"),
    env: cliEnv(repo),
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const stderr = new Response(person.stderr).text();
  await waitFor(() => existsSync(ready), `the person's turn ${turn} to write ${ready}`);
  person.kill("SIGINT");
  return { exitCode: await person.exited, stderr: await stderr };
}

async function endLeftGroup(sleeper: string): Promise<void> {
  const group = Number(readFileSync(marker("leader"), "utf8").trim());
  const member = Number(readFileSync(sleeper, "utf8").trim());
  process.kill(-group, SIGKILL);
  await waitFor(() => !alive(member), "the member that the agent group left");
}

const STOP_AND_OUTLIVE = `${WRITE_OWN_FILE}; ${STOP_RUN}; sleep ${OUTLIVE_SECONDS}`;
const MOST_ALTERNATING_TURNS = SKIPPED_RUNS_BEFORE_BLOCK * INTERRUPTED_RUNS_BEFORE_BLOCK;
const ALTERNATIONS = [
  { even: KILL_RUN, first: "a stop", odd: STOP_AND_OUTLIVE, turns: MOST_ALTERNATING_TURNS - 1 },
  { even: STOP_AND_OUTLIVE, first: "a death", odd: KILL_RUN, turns: MOST_ALTERNATING_TURNS },
];

const DYING = [
  { name: "after it wrote its file", script: `${WRITE_OWN_FILE}; ${KILL_RUN}` },
  { name: "before it wrote anything", script: KILL_RUN },
  { name: "and outlives it", script: `${WRITE_OWN_FILE}; ${KILL_RUN}; sleep ${OUTLIVE_SECONDS}` },
];

describe("a run that dies while it drives a task", () => {
  for (const dying of DYING) {
    test(
      `gives an agent that kills its run on every turn ${dying.name} 2 turns in 4 runs and then blocks the task`,
      async () => {
        const agent = await oneTask(dying.script);

        const runs: Attempt[] = [];
        for (let index = 0; index < RUNS; index += 1) runs.push(await attempt());

        expect(agent.turns()).toHaveLength(SKIPPED_RUNS_BEFORE_BLOCK);
        expect(runs.slice(0, SKIPPED_RUNS_BEFORE_BLOCK).map((run) => run.report)).toEqual([null, null]);
        for (const run of runs.slice(SKIPPED_RUNS_BEFORE_BLOCK)) {
          const task = taskOf(run.report as QueueReport, "a");
          expect(task).toMatchObject({ action: answerAction("a"), outcome: "blocked", reason: boundQuestion("a") });
        }
        expect(agentEntries(runs[RUNS - 1]?.report ?? null, "a")).toEqual([]);
        expect(readLeaseFile(repo, "a")).toMatchObject({ agent: null, state: "blocked" });
      },
      RUN_TIMEOUT_MS,
    );
  }

  test(
    "resumes and integrates a task that the bound blocked once a person answers in its worktree",
    async () => {
      const answered = marker("answered");
      const agent = await oneTask(`if [ -e '${answered}' ]; then ${WRITE_OWN_FILE}; else ${KILL_RUN}; fi`);
      for (let index = 0; index <= SKIPPED_RUNS_BEFORE_BLOCK; index += 1) await attempt();
      expect(readLeaseFile(repo, "a")).toMatchObject({ agent: null, state: "blocked" });
      writeFileSync(answered, "");

      const answer = await ari(repo, ["approve", "a", "--answer", "Go on"], { cwd: worktreeOf(repo, "a") });
      const next = await runAll(repo);

      expect(answer.exitCode).toBe(0);
      expect(agentEntries(next.report, "a")).toEqual([]);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(SKIPPED_RUNS_BEFORE_BLOCK + 1);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "gives an agent that kills its worker on every turn 2 turns with --workers 2 and then blocks the task",
    async () => {
      const agent = await oneTask(`${WRITE_OWN_FILE}; kill -9 $PPID; sleep ${OUTLIVE_SECONDS}`);

      const outcomes: string[] = [];
      const reports: QueueReport[] = [];
      for (let index = 0; index < RUNS; index += 1) {
        const { report } = await runAll(repo, { args: WORKERS });
        reports.push(report);
        outcomes.push(taskOf(report, "a").outcome);
      }

      expect(agent.turns()).toHaveLength(SKIPPED_RUNS_BEFORE_BLOCK);
      expect(outcomes).toEqual(["skipped", "skipped", "blocked", "blocked"]);
      expect(taskOf(reports[2] as QueueReport, "a")).toMatchObject({
        action: answerAction("a"),
        reason: boundQuestion("a"),
      });
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "counts a run whose agent group outlived it, which recovery leaves leftover, and blocks the task after 2 turns",
    async () => {
      const sleeper = marker("sleeper");
      const member = `sleep ${OUTLIVE_SECONDS} >/dev/null 2>&1 </dev/null & echo $! > '${sleeper}'`;
      const agent = await oneTask(
        `echo $$ > '${marker("leader")}'; ${WRITE_OWN_FILE}; ${member}; ${AWAIT_RECORDED_GROUP}; ${KILL_RUN}; exit 0`,
      );

      const runs: Attempt[] = [];
      for (let index = 0; index < LEFTOVER_RUNS; index += 1) {
        const run = await attempt();
        runs.push(run);
        if (run.report !== null && taskOf(run.report, "a").outcome === "leftover") await endLeftGroup(sleeper);
      }

      expect(runs.map((run) => (run.report === null ? null : taskOf(run.report, "a").outcome))).toEqual([
        null,
        "leftover",
        null,
        "leftover",
        "blocked",
      ]);
      expect(agent.turns()).toHaveLength(SKIPPED_RUNS_BEFORE_BLOCK);
      expect(taskOf(runs[LEFTOVER_RUNS - 1]?.report as QueueReport, "a")).toMatchObject({
        action: answerAction("a"),
        reason: boundQuestion("a"),
      });
      expect(readLeaseFile(repo, "a")).toMatchObject({ agent: null, state: "blocked" });
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "starts the count again after every turn that settles, so runs that each settle a turn before they die never block the task",
    async () => {
      const lease = join(runDirectory(repo), "tasks", "a.json");
      const copy = `cp '${lease}' "${marker("lease")}.$n.json"`;
      const agent = await oneTask(
        turnScript(
          [`${copy}; exit 0`, `${copy}; ${KILL_RUN}`, `${copy}; exit 0`, `${copy}; ${KILL_RUN}`],
          `${copy}; ${WRITE_OWN_FILE}`,
        ),
        basicContract("a", { budget: { attempts: 5 } }),
      );

      const first = await attempt();
      const second = await attempt();
      const third = await runAll(repo);

      expect([first.report, second.report]).toEqual([null, null]);
      expect(taskOf(third.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(5);
      const counts = [1, 2, 3, 4, 5].map(
        (turn) => JSON.parse(readFileSync(marker(`lease.${turn}.json`), "utf8")).skippedRuns ?? 0,
      );
      expect(counts).toEqual([0, 0, 1, 0, 1]);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a run that ari stopped on a signal", () => {
  for (const signal of SIGNALS) {
    test(
      `records a ${signal.name} of ari run --all in the lease, never counts that run, and integrates the task after one killed run`,
      async () => {
        const agent = await oneTask(turnScript([waiting(), KILL_RUN], WRITE_OWN_FILE));
        const run = spawnAri(repo, ["run", "--all", "--json"]);
        await waitFor(() => existsSync(started(1)), "turn 1");
        run.kill(signal.name);

        expect(await run.exited).toBe(signal.code);
        expect(readLeaseFile(repo, "a")).toMatchObject({ interrupted: true, state: "running" });

        const killed = await attempt();

        expect(killed.report).toBeNull();
        expect(agentEntries(newestReport(repo), "a")).toEqual([]);
        expect(leaseKeys("a")).not.toContain("interrupted");
        expect(leaseKeys("a")).not.toContain("skippedRuns");

        const next = await runAll(repo);

        expect(taskOf(next.report, "a").outcome).toBe("integrated");
        expect(agent.turns()).toHaveLength(3);
        expect(agent.prompts()[1]).toContain(INTERRUPTED_LINE);
        expect(agent.prompts()[2]).toContain(INTERRUPTED_LINE);
        expect(await attemptsOnBranch("a")).toBe(0);
      },
      RUN_TIMEOUT_MS,
    );
  }

  test(
    "starts the count of ended runs again after a Ctrl-C, so a death, a Ctrl-C and one killed run leave the task resumable",
    async () => {
      const agent = await oneTask(turnScript([waiting(), waiting(), KILL_RUN], WRITE_OWN_FILE));
      await vanishedRun(1);
      const run = spawnAri(repo, ["run", "--all", "--json"]);
      await waitFor(() => existsSync(started(2)), "turn 2");
      const counted = readLeaseFile(repo, "a").skippedRuns;
      run.kill("SIGINT");

      expect(await run.exited).toBe(SIGINT_EXIT);
      expect(counted).toBe(1);
      expect(readLeaseFile(repo, "a")).toMatchObject({ interrupted: true, state: "running" });
      expect(leaseKeys("a")).not.toContain("skippedRuns");

      const killed = await attempt();
      const next = await runAll(repo);

      expect(killed.report).toBeNull();
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(4);
      expect(agent.prompts()[3]).toContain(INTERRUPTED_LINE);
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "records a Ctrl-C of ari run --all --workers 2 that arrives while it starts the worker of a resumed task",
    async () => {
      const agent = await oneTask(turnScript([waiting()], WRITE_OWN_FILE));
      await vanishedRun(1);
      const lease = join(runDirectory(repo), "tasks", "a.json");
      const shim = gitShim(repo, { interruptWhen: { file: lease, holds: '"skippedRuns": *1' } });

      const stopped = await ari(repo, ["run", "--all", ...WORKERS, "--json"], { env: shimmedEnv(repo, shim) });

      expect(existsSync(marker("git-shim-interrupted"))).toBe(true);
      expect(stopped.exitCode).toBe(SIGINT_EXIT);
      expect(agent.turns()).toHaveLength(1);
      expect(readLeaseFile(repo, "a")).toMatchObject({ interrupted: true, state: "running" });
      expect(leaseKeys("a")).not.toContain("skippedRuns");

      const next = await runAll(repo);

      expect(agentEntries(next.report, "a")).toEqual([]);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
      expect(agent.prompts()[1]).toContain(INTERRUPTED_LINE);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "leaves the crash of a worker counted when a Ctrl-C of ari run --all --workers 2 arrives after it, while another task still runs",
    async () => {
      const agent = queueAgent(
        repo,
        [
          `if [ "$id" = a ]; then ${WRITE_OWN_FILE}; kill -9 $PPID; sleep ${OUTLIVE_SECONDS}; fi`,
          `if [ "$id" = b ]; then ${waiting()}; ${WRITE_OWN_FILE}; fi`,
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);
      const run = spawnAri(repo, ["run", "--all", ...WORKERS, "--json"]);
      await waitFor(() => taskIn(newestReport(repo), "a")?.outcome === "skipped", "the crash of a's worker");
      run.kill("SIGINT");

      expect(await run.exited).toBe(SIGINT_EXIT);
      expect(leaseKeys("a")).not.toContain("interrupted");
      expect(readLeaseFile(repo, "b")).toMatchObject({ interrupted: true, state: "running" });

      writeFileSync(marker("release"), "");
      const second = await runAll(repo, { args: WORKERS });
      const third = await runAll(repo, { args: WORKERS });

      expect(taskOf(second.report, "a").outcome).toBe("skipped");
      expect(taskOf(second.report, "b").outcome).toBe("integrated");
      expect(taskOf(third.report, "a")).toMatchObject({
        action: answerAction("a"),
        outcome: "blocked",
        reason: boundQuestion("a"),
      });
      expect(turnsIn(agent, "a")).toBe(SKIPPED_RUNS_BEFORE_BLOCK);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "leaves a death unmarked when a Ctrl-C stops the run that is still recovering the task, so the next run counts it",
    async () => {
      const agent = await oneTask(turnScript([waiting()], WRITE_OWN_FILE));
      await vanishedRun(1);
      const log = join(repo.parent, "git-calls.log");
      const shim = gitShim(repo, { interruptWhen: { file: log, holds: `${WORKTREES}/a[[:space:]]` } });

      const stopped = await ari(repo, ["run", "--all", "--json"], { env: shimmedEnv(repo, shim) });

      expect(existsSync(marker("git-shim-interrupted"))).toBe(true);
      expect(stopped.exitCode).toBe(SIGINT_EXIT);
      expect(agent.turns()).toHaveLength(1);
      expect(leaseKeys("a")).not.toContain("interrupted");

      const next = await runAll(repo);

      expect(agentEntries(next.report, "a")).toEqual(["agent-gone"]);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "says on stderr when the clean-up of a Ctrl-C cannot record the interrupt in the task's lease",
    async () => {
      const lease = join(runDirectory(repo), "tasks", "a.json");
      const broken = marker("broken");
      await oneTask(
        turnScript(
          [waiting(), `${AWAIT_RECORDED_GROUP}; printf 'broken' > '${lease}'; : > '${broken}'; ${waiting()}`],
          WRITE_OWN_FILE,
        ),
      );
      await vanishedRun(1);

      const stopped = await stoppedPerson(2, broken);

      expect(stopped.exitCode).toBe(SIGINT_EXIT);
      expect(stopped.stderr).toContain(
        `ari could not clean up after an interrupt: recording the interrupt in the run lease of task "a" failed: ${lease} is not valid JSON`,
      );
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "records a person's Ctrl-C of ari run in the worktree of a running lease, and integrates the task after one killed run",
    async () => {
      const agent = await oneTask(turnScript([waiting(), waiting(), KILL_RUN], WRITE_OWN_FILE));
      await vanishedRun(1);

      expect(await interruptedPerson(2)).toBe(SIGINT_EXIT);
      expect(readLeaseFile(repo, "a")).toMatchObject({ interrupted: true, state: "running" });

      const killed = await attempt();

      expect(killed.report).toBeNull();
      expect(agentEntries(newestReport(repo), "a")).toEqual([]);

      const next = await runAll(repo);

      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(4);
      expect(agent.prompts()[3]).toContain(INTERRUPTED_LINE);
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "records a person's Ctrl-C of ari run in the worktree of an unavailable lease, and integrates the task after one killed run",
    async () => {
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      const agent = await oneTask(turnScript(["exit 3", waiting(), KILL_RUN], WRITE_OWN_FILE));
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("unavailable");

      expect(await interruptedPerson(2)).toBe(SIGINT_EXIT);
      expect(readLeaseFile(repo, "a")).toMatchObject({ interrupted: true, state: "unavailable" });

      const killed = await attempt();

      expect(killed.report).toBeNull();
      expect(agentEntries(newestReport(repo), "a")).toEqual([]);

      const next = await runAll(repo);

      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(4);
      expect(agent.prompts()[2]).toContain(INTERRUPTED_LINE);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("an agent that stops its run with a signal that ari handles", () => {
  test(
    `gets ${INTERRUPTED_RUNS_BEFORE_BLOCK} turns in ${STOPPED_RUNS} runs when it stops ari run --all on every turn, and then the task is blocked`,
    async () => {
      const agent = await oneTask(`${WRITE_OWN_FILE}; ${STOP_RUN}; sleep ${OUTLIVE_SECONDS}`);

      const runs: Attempt[] = [];
      for (let index = 0; index < STOPPED_RUNS; index += 1) runs.push(await attempt());

      expect(agent.turns()).toHaveLength(INTERRUPTED_RUNS_BEFORE_BLOCK);
      expect(runs.slice(0, INTERRUPTED_RUNS_BEFORE_BLOCK).map((run) => run.report)).toEqual([null, null, null]);
      for (const run of runs.slice(INTERRUPTED_RUNS_BEFORE_BLOCK)) {
        const task = taskOf(run.report as QueueReport, "a");
        expect(task).toMatchObject({ action: answerAction("a"), outcome: "blocked", reason: stoppedQuestion("a") });
      }
      expect(agentEntries(runs[STOPPED_RUNS - 1]?.report ?? null, "a")).toEqual([]);
      expect(readLeaseFile(repo, "a")).toMatchObject({ agent: null, state: "blocked" });
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    `gets ${INTERRUPTED_RUNS_BEFORE_BLOCK} turns when it stops its worker on every turn with --workers 2, and then the task is blocked`,
    async () => {
      const agent = await oneTask(`${WRITE_OWN_FILE}; kill $PPID; sleep ${OUTLIVE_SECONDS}`);

      const reports: QueueReport[] = [];
      for (let index = 0; index < STOPPED_RUNS; index += 1)
        reports.push((await runAll(repo, { args: WORKERS })).report);

      expect(agent.turns()).toHaveLength(INTERRUPTED_RUNS_BEFORE_BLOCK);
      expect(reports.map((report) => taskOf(report, "a").outcome)).toEqual([
        "skipped",
        "skipped",
        "skipped",
        "blocked",
        "blocked",
      ]);
      expect(taskOf(reports[INTERRUPTED_RUNS_BEFORE_BLOCK] as QueueReport, "a")).toMatchObject({
        action: answerAction("a"),
        reason: stoppedQuestion("a"),
      });
    },
    RUN_TIMEOUT_MS,
  );

  for (const order of ALTERNATIONS) {
    test(
      `keeps its count through runs that died in between, so stops and deaths that alternate from ${order.first} still block the task after ${order.turns} turns`,
      async () => {
        const count = marker("turns");
        const agent = await oneTask(
          [
            `n=$(( $(cat '${count}' 2>/dev/null || echo 0) + 1 )); echo "$n" > '${count}'`,
            `if [ $(( n % 2 )) = 1 ]; then ${order.odd}; else ${order.even}; fi`,
          ].join("\n"),
        );

        const runs: Attempt[] = [];
        for (let index = 0; index <= order.turns; index += 1) runs.push(await attempt());

        expect(agent.turns()).toHaveLength(order.turns);
        expect(runs.slice(0, -1).map((run) => run.report)).toEqual(Array(order.turns).fill(null));
        expect(taskOf(runs.at(-1)?.report as QueueReport, "a")).toMatchObject({
          action: answerAction("a"),
          outcome: "blocked",
          reason: stoppedQuestion("a"),
        });
      },
      RUN_TIMEOUT_MS,
    );
  }
});

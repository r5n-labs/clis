import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import {
  basicContract,
  type QueueAgent,
  type QueueReport,
  readLeaseFile,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  worktreeOf,
} from "../helpers/run-queue";
import {
  finished,
  fixtureFile,
  newestReport,
  starts,
  startWorkers,
  waitFor,
  workersAgent,
  workersDirectory,
} from "../helpers/workers";

const TASKS = ["int-one", "int-two"];
const BACKGROUND_SECONDS = 60;
const RUN_TIMEOUT_MS = 120_000;
const LINGER_SECONDS = 4;
const EXECUTABLE_MODE = 0o755;
const SIGNALS = [
  { code: 130, name: "SIGINT" },
  { code: 143, name: "SIGTERM" },
] as const;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function file(name: string): string {
  return fixtureFile(repo, name);
}

function pidIn(name: string): number {
  return Number(readFileSync(file(name), "utf8").trim());
}

function recordIn(id: string): string {
  return readFileSync(join(worktreeOf(repo, id), ".ari", "tasks", `${id}.json`), "utf8");
}

async function waitingAgents(): Promise<QueueAgent> {
  const agent = workersAgent(
    repo,
    [
      "started",
      'case "$1" in',
      `  *"was interrupted before ari checked it"*) : > "${file("$id.resumed")}"; write_own; ended ;;`,
      `  *) write_own; sleep ${BACKGROUND_SECONDS} & echo $! > "${file("$id.background")}"; echo $$ > "${file("$id.leader")}"; await_file "${file("never")}" ;;`,
      "esac",
    ].join("\n"),
  );
  await repo.commitAll("agent");
  await readyTasks(
    repo,
    TASKS.map((id) => basicContract(id)),
  );
  return agent;
}

function promptsOf(agent: QueueAgent, id: string): string[] {
  return agent.prompts().filter((prompt) => prompt.includes(`scope of task "${id}"`));
}

function holdCheckout(id: string): void {
  const hooks = join(repo.root, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  const hook = join(hooks, "post-checkout");
  writeFileSync(
    hook,
    [
      "#!/bin/sh",
      'case "$PWD" in',
      `  */${id}) : > "${file(`${id}.held`)}"; until [ -e "${file("release")}" ]; do sleep 0.1; done ;;`,
      "esac",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(hook, EXECUTABLE_MODE);
}

function workerFilesOf(id: string): string[] {
  const directory = workersDirectory(repo);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((run) =>
    readdirSync(join(directory, run)).filter((name) => name.startsWith(`${id}.`)),
  );
}

describe("ari run --all --workers 2 interrupted while it prepares a task", () => {
  test(
    "starts no child for that task, even when the preparation ends while the running children stop",
    async () => {
      const [first = "", second = ""] = TASKS;
      workersAgent(
        repo,
        [
          "started",
          'case "$id" in',
          `  ${first}) trap ': > "${file(`${first}.stopping`)}"; sleep ${LINGER_SECONDS}; exit 143' TERM; : > "${file(`${first}.leader`)}"; await_file "${file("never")}" ;;`,
          "  *) ended ;;",
          "esac",
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(
        repo,
        TASKS.map((id) => basicContract(id)),
      );
      holdCheckout(second);
      const run = startWorkers(repo, ["--workers", "2", "--json"]);
      await waitFor(() => existsSync(file(`${first}.leader`)) && existsSync(file(`${second}.held`)), "the hold");

      process.kill(run.pid, "SIGTERM");
      await waitFor(() => existsSync(file(`${first}.stopping`)), "the first agent to get the stop");
      writeFileSync(file("release"), "");
      const result = await finished(run);

      expect(result.exitCode).toBe(143);
      expect(workerFilesOf(first)).not.toEqual([]);
      expect(workerFilesOf(second)).toEqual([]);
      expect(starts(repo, second)).toEqual([]);
      expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
      expect(newestReport(repo)?.state).toBe("interrupted");
    },
    RUN_TIMEOUT_MS,
  );
});

describe("ari run --all --workers 2 interrupted", () => {
  for (const signal of SIGNALS) {
    test(
      `stops every child and agent on ${signal.name} before it exits, changes no record and resumes both tasks next time`,
      async () => {
        const agent = await waitingAgents();
        const run = startWorkers(repo, ["--workers", "2", "--json"]);
        await waitFor(() => TASKS.every((id) => existsSync(file(`${id}.leader`))), "both agents");
        const records = Object.fromEntries(TASKS.map((id) => [id, recordIn(id)]));
        const children = TASKS.map((id) => starts(repo, id)[0]?.ppid ?? 0);
        const agentPids = TASKS.flatMap((id) => [pidIn(`${id}.leader`), pidIn(`${id}.background`)]);

        process.kill(run.pid, signal.name);
        const result = await finished(run);

        expect(result.exitCode).toBe(signal.code);
        for (const pid of children) expect(alive(pid)).toBe(false);
        await waitFor(() => agentPids.every((pid) => !alive(pid)), "the agents and their background processes");
        for (const id of TASKS) {
          expect(recordIn(id)).toBe(records[id] ?? "");
          expect(JSON.parse(recordIn(id)).attempts).toBe(0);
        }
        expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
        expect(newestReport(repo)?.state).toBe("interrupted");
        for (const id of TASKS) expect(readLeaseFile(repo, id)).toMatchObject({ interrupted: true, state: "running" });
        const earlier = Object.fromEntries(TASKS.map((id) => [id, promptsOf(agent, id).length]));

        const next = await runAll(repo, { args: ["--workers", "2"] });

        expect(next.exitCode).toBe(0);
        const report: QueueReport = next.report;
        for (const id of TASKS) {
          expect(taskOf(report, id).outcome).toBe("integrated");
          expect(promptsOf(agent, id)[earlier[id] ?? 0]).toContain(INTERRUPTED_LINE);
          expect(promptsOf(agent, id)).toHaveLength((earlier[id] ?? 0) + 1);
        }
        expect(report.recovered.filter((entry) => entry.kind === "agent-gone")).toEqual([]);
      },
      RUN_TIMEOUT_MS,
    );
  }
});

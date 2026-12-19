import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, NO_RETRIES } from "../helpers/run";
import {
  basicContract,
  gitShim,
  type QueueAgent,
  type QueueReport,
  queueAgent,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import type { ContractFields } from "../helpers/tasks";

const RUN_TIMEOUT_MS = 120_000;
const TURN_TIMEOUT_SECONDS = 2;
const LONG_SLEEP_SECONDS = 30;
const LOCK = '"$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/lock.json"';
const KILL_RUN = `kill -9 $(sed -n 's/.*"pid": *\\([0-9]*\\).*/\\1/p' ${LOCK})`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function killingCheck(id: string): ContractFields {
  const once = marker("killed-once");
  const run = `if [ ! -e '${once}' ]; then : > '${once}'; ${KILL_RUN}; sleep 1; fi; ls ${id}/file.txt`;
  return basicContract(id, { checks: { exists: { run } } });
}

async function oneTask(script: string, fields: ContractFields = basicContract("a")): Promise<QueueAgent> {
  const agent = queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(repo, [fields]);
  return agent;
}

function kinds(report: QueueReport): string[] {
  return report.recovered.map((entry) => entry.kind);
}

async function attemptsOnBranch(id: string): Promise<number> {
  return JSON.parse(await repo.git("show", `ari/integration:.ari/tasks/${id}.json`)).attempts;
}

async function killedRun(env: Record<string, string> = {}): Promise<void> {
  const killed = await ari(repo, ["run", "--all", "--json"], { env });
  expect(killed.stdout).toBe("");
}

describe("a run that dies before a turn's settle", () => {
  test(
    "spends no attempt when the run dies during a timed-out turn's success-only settle",
    async () => {
      const first = marker("first");
      editConfig(repo, (config) => {
        config.run = { ...NO_RETRIES, turnTimeoutSeconds: TURN_TIMEOUT_SECONDS };
      });
      const agent = await oneTask(
        `if [ ! -e '${first}' ]; then : > '${first}'; sleep ${LONG_SLEEP_SECONDS}; fi; ${WRITE_OWN_FILE}`,
        killingCheck("a"),
      );
      await killedRun();
      expect(existsSync(marker("killed-once"))).toBe(true);
      const turns = agent.turns().length;

      const next = await runAll(repo);

      expect(kinds(next.report)).toContain("agent-gone");
      expect(kinds(next.report)).not.toContain("turn-settled");
      expect(agent.turns()).toHaveLength(turns + 1);
      expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "spends no attempt when the run dies after ari found that a turn exited non-zero without changing the tree, before it settles",
    async () => {
      const first = marker("first");
      const armed = marker("armed");
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      const agent = await oneTask(
        `if [ ! -e '${first}' ]; then : > '${first}'; : > '${armed}'; exit 3; fi; ${WRITE_OWN_FILE}`,
      );
      const shim = gitShim(repo, { armedBy: armed, killAfter: "*write-tree*" });
      await killedRun(shimmedEnv(repo, shim));
      expect(existsSync(marker("git-shim-matched"))).toBe(true);
      expect(existsSync(marker("git-shim-killed"))).toBe(true);
      const turns = agent.turns().length;

      const next = await runAll(repo);

      expect(kinds(next.report)).toContain("agent-gone");
      expect(kinds(next.report)).not.toContain("turn-settled");
      expect(agent.turns()).toHaveLength(turns + 1);
      expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "still settles a turn that exited non-zero after it changed the tree, without a new turn, when its run died",
    async () => {
      const agent = await oneTask(`${WRITE_OWN_FILE}; exit 3`, killingCheck("a"));
      await killedRun();
      const turns = agent.turns().length;

      const next = await runAll(repo);

      expect(kinds(next.report)).toContain("turn-settled");
      expect(agent.turns()).toHaveLength(turns);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(await attemptsOnBranch("a")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );
});

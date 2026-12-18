import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, NO_RETRIES } from "../helpers/run";
import {
  basicContract,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
  writeLeaseFile,
} from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;
const BREAK_CONFIG = "echo '{' > .ari/config.json";
const EXECUTABLE_MODE = 0o755;
const LEASE_KEYS_OF_ARI_0_10 = [
  "action",
  "agent",
  "branch",
  "commit",
  "fork",
  "pid",
  "reason",
  "run",
  "start",
  "state",
  "step",
  "task",
  "tip",
  "unavailableRuns",
  "updated",
  "version",
  "worktree",
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function firstTurns(count: number, action: string): string {
  const counter = marker("turn-count");
  return [
    `n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n+1)); echo $n > '${counter}'`,
    `if [ $n -le ${count} ]; then ${action}; exit 0; fi`,
    WRITE_OWN_FILE,
  ].join("; ");
}

function answerAction(id: string): { command: string; cwd: string } {
  return { command: `ari approve ${id} --answer "<answer>"`, cwd: worktreeOf(repo, id) };
}

async function integratedKnowledgeHolding(text: string): Promise<string[]> {
  const listed = await repo.git("ls-tree", "--name-only", "ari/integration", ".ari/knowledge/");
  const files = listed.split("\n").filter((line) => line.length > 0);
  const holding: string[] = [];
  for (const file of files) if ((await repo.git("show", `ari/integration:${file}`)).includes(text)) holding.push(file);
  return holding;
}

async function restoreConfig(id: string): Promise<void> {
  await repo.gitIn(worktreeOf(repo, id), "checkout", "--", ".ari/config.json");
}

async function oneTask(script: string, id = "k"): Promise<ReturnType<typeof queueAgent>> {
  const agent = queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract(id)]);
  return agent;
}

describe("a skipped lease", () => {
  test(
    "resumes a task that a turn's broken configuration skipped once a person restores the file",
    async () => {
      const agent = await oneTask(firstTurns(1, BREAK_CONFIG));

      const first = await runAll(repo);

      const skipped = taskOf(first.report, "k");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain(
        `fix it in ${worktreeOf(repo, "k")}, and the next 'ari run --all' resumes the task`,
      );
      expect(readLeaseFile(repo, "k")).toMatchObject({ skippedRuns: 1, state: "skipped" });
      await restoreConfig("k");

      const second = await runAll(repo);

      expect(second.exitCode).toBe(0);
      expect(second.report.state).toBe("finished");
      expect(taskOf(second.report, "k").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "blocks a resumed task whose turn broke the file again, keeps it blocked while the file is broken, and integrates it after the repair and the answer",
    async () => {
      const agent = await oneTask(firstTurns(2, BREAK_CONFIG));
      const worktree = worktreeOf(repo, "k");
      expect(taskOf((await runAll(repo)).report, "k").outcome).toBe("skipped");
      await restoreConfig("k");

      const second = await runAll(repo);

      const blocked = taskOf(second.report, "k");
      expect(blocked).toMatchObject({ action: answerAction("k"), outcome: "blocked" });
      expect(blocked.reason).toContain('Task "k" was skipped in 2 runs in a row');
      expect(blocked.reason).toContain(`Fix the cause in ${worktree} and answer`);
      expect(Object.keys(readLeaseFile(repo, "k"))).not.toContain("skippedRuns");

      const third = await runAll(repo);

      expect(taskOf(third.report, "k")).toMatchObject({ action: answerAction("k"), outcome: "blocked" });
      const kept = third.report.kept.find((entry) => entry.worktree === worktree);
      expect(kept?.reason).toContain(
        `fix it in ${worktree}, then answer there with 'ari approve k --answer "<answer>"'`,
      );
      expect(agent.turns()).toHaveLength(2);
      await restoreConfig("k");
      expect((await ari(repo, ["approve", "k", "--answer", "The file is restored"], { cwd: worktree })).exitCode).toBe(
        0,
      );

      const fourth = await runAll(repo);

      expect(taskOf(fourth.report, "k").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(3);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps the finished work of a task whose turn broke its configuration after its own ari done",
    async () => {
      await oneTask(firstTurns(1, `${WRITE_OWN_FILE}; ari done >/dev/null 2>&1; ${BREAK_CONFIG}`));
      const worktree = worktreeOf(repo, "k");
      expect(taskOf((await runAll(repo)).report, "k").outcome).toBe("skipped");

      const broken = await runAll(repo);

      expect(existsSync(join(worktree, "k", "file.txt"))).toBe(true);
      const kept = broken.report.kept.find((entry) => entry.worktree === worktree);
      expect(kept?.reason).toContain(`fix it in ${worktree}`);
      expect(kept?.reason).not.toContain("--force");
      await restoreConfig("k");

      const repaired = await runAll(repo);

      expect(taskOf(repaired.report, "k").outcome).toBe("integrated");
      expect(await repo.git("show", "ari/integration:k/file.txt")).toBe("done");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "skips a task whose turn left an embedded repository, blocks it in the next run, and integrates it after a person removes it and answers, keeping the answer out of the project's decisions",
    async () => {
      const cleaned = marker("cleaned");
      const agent = await oneTask(`if [ ! -e '${cleaned}' ]; then git init -q nested; exit 0; fi; ${WRITE_OWN_FILE}`);
      const worktree = worktreeOf(repo, "k");

      const first = await runAll(repo);

      expect(taskOf(first.report, "k").outcome).toBe("skipped");
      expect(taskOf(first.report, "k").reason).toContain(`fix it in ${worktree}`);

      const second = await runAll(repo);

      const blocked = taskOf(second.report, "k");
      expect(blocked).toMatchObject({ action: answerAction("k"), outcome: "blocked" });
      expect(blocked.reason).toContain('Task "k" was skipped in 2 runs in a row');
      expect(agent.turns()).toHaveLength(1);
      rmSync(join(worktree, "nested"), { force: true, recursive: true });
      writeFileSync(cleaned, "");
      const answered = await ari(repo, ["approve", "k", "--answer", "Removed it"], { cwd: worktree });
      expect(answered.exitCode).toBe(0);
      expect(answered.stdout).toContain("the answer to the run's own question is a task note");

      const third = await runAll(repo);

      expect(taskOf(third.report, "k").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
      expect(await integratedKnowledgeHolding("Removed it")).toEqual([]);
      const record = JSON.parse(await repo.git("show", "ari/integration:.ari/tasks/k.json")) as TaskRecord;
      expect(record.history.findLast((event) => event.type === "blocked")?.by).toBe("ari run");
      expect(record.notes).toContainEqual(expect.objectContaining({ promoted: false, text: "Removed it" }));
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps the work of a started task whose record a person reset, and integrates it once the person commits that work",
    async () => {
      await oneTask(firstTurns(1, `${WRITE_OWN_FILE}; ${BREAK_CONFIG}`));
      const worktree = worktreeOf(repo, "k");
      expect(taskOf((await runAll(repo)).report, "k").outcome).toBe("skipped");
      await repo.gitIn(worktree, "checkout", "--", ".ari");

      const reset = await runAll(repo);

      const reason = taskOf(reset.report, "k").reason ?? "";
      expect(reason).toContain(`the record of task "k" in ${worktree} reads ready although the task started there`);
      expect(reason).toContain("changes in k/file.txt");
      expect(reason).toContain("commit it on ari/task/k there");
      const kept = reset.report.kept.find((entry) => entry.worktree === worktree);
      expect(kept?.reason).toBe(reason);
      expect(reason).not.toContain("--force");
      expect(existsSync(join(worktree, "k", "file.txt"))).toBe(true);
      await repo.gitIn(worktree, "add", "k");
      await repo.gitIn(worktree, "commit", "--quiet", "-m", "Keep the work");

      const committed = await runAll(repo);

      expect(taskOf(committed.report, "k").outcome).toBe("integrated");
      expect(await repo.git("show", "ari/integration:k/file.txt")).toBe("done");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "does not count a run whose agent could not start toward the skipped runs in a row",
    async () => {
      const script = marker("agent.sh");
      const away = marker("agent.sh.away");
      writeFileSync(script, `#!/bin/sh\n${BREAK_CONFIG}\n`);
      chmodSync(script, EXECUTABLE_MODE);
      editConfig(repo, (config) => {
        config.agents = { script: { command: [script, "{prompt}"] } };
        config.routing = { default: "script" };
      });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("k")]);
      expect(taskOf((await runAll(repo)).report, "k").outcome).toBe("skipped");
      await restoreConfig("k");
      renameSync(script, away);

      const unstarted = await runAll(repo);

      expect(taskOf(unstarted.report, "k").outcome).toBe("unavailable");
      expect(Object.keys(readLeaseFile(repo, "k"))).not.toContain("skippedRuns");
      renameSync(away, script);

      const again = await runAll(repo);

      expect(taskOf(again.report, "k").outcome).toBe("skipped");
      expect(readLeaseFile(repo, "k")).toMatchObject({ skippedRuns: 1, state: "skipped" });
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "writes a lease that was never skipped with exactly the keys that ari 0.10 reads",
    async () => {
      await oneTask(`ari task "$id" --block "Which API?"`);

      const result = await runAll(repo);

      expect(taskOf(result.report, "k").outcome).toBe("blocked");
      expect(Object.keys(readLeaseFile(repo, "k")).sort()).toEqual(LEASE_KEYS_OF_ARI_0_10);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a lease that a person lets go on during a run", () => {
  test(
    "resumes a blocked task that a person answers while another task's turn runs, in that same run",
    async () => {
      const blockedOnce = marker("a-blocked");
      const started = marker("b-started");
      const release = marker("release");
      const agent = queueAgent(
        repo,
        [
          'case "$id" in',
          `  a) if [ ! -e '${blockedOnce}' ]; then : > '${blockedOnce}'; ari task a --block "Which API?"; exit 0; fi; ${WRITE_OWN_FILE} ;;`,
          `  b) : > '${started}'; until [ -e '${release}' ]; do sleep 0.1; done; ${WRITE_OWN_FILE} ;;`,
          "esac",
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);
      const run = spawnAri(repo, ["run", "--all", "--json"]);
      await waitFor(() => existsSync(started), "the turn of b");
      const answered = await ari(repo, ["approve", "a", "--answer", "The new one"], { cwd: worktreeOf(repo, "a") });
      writeFileSync(release, "");
      const stdout = await new Response(run.stdout).text();

      expect(answered.exitCode).toBe(0);
      expect(await run.exited).toBe(0);
      const report = JSON.parse(stdout) as QueueReport;
      expect(taskOf(report, "a").outcome).toBe("integrated");
      expect(taskOf(report, "b").outcome).toBe("integrated");
      expect(agent.turns().filter((turn) => turn.cwd === worktreeOf(repo, "a"))).toHaveLength(2);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a creating lease", () => {
  test(
    "goes on with a task whose record its run had already started, and integrates it in the same run",
    async () => {
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      await oneTask(firstTurns(1, "exit 3"));
      expect(taskOf((await runAll(repo)).report, "k").outcome).toBe("unavailable");
      const record = JSON.parse(readFileSync(join(worktreeOf(repo, "k"), ".ari", "tasks", "k.json"), "utf8"));
      expect(record.status).toBe("active");
      writeLeaseFile(repo, "k", { ...readLeaseFile(repo, "k"), action: null, reason: null, state: "creating" });

      const result = await runAll(repo);

      expect(result.exitCode).toBe(0);
      expect(taskOf(result.report, "k").outcome).toBe("integrated");
      expect(result.report.recovered.map((entry) => entry.kind)).not.toContain("creating-removed");
    },
    RUN_TIMEOUT_MS,
  );
});

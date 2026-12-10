import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AriOptions, ari, ariJson, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  basicContract,
  type ErrorDocument,
  type QueueReport,
  queueAgent,
  readyTasks,
  runAll,
  runAllRefused,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

type Suggestion = { command: string; reason: string };

const EXECUTABLE_MODE = 0o755;
const OLDER_REPORTS = 25;
const KEPT_REPORTS = 20;
const POLL_MS = 100;
const POLLS = 300;
const REFUSE_HOOK = "#!/bin/sh\necho 'refused by hook'\nexit 1\n";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

const REPORT_TYPES: Record<string, string> = {
  branch: "string",
  diverged: "boolean",
  drafts: "array",
  endedAt: "string",
  kept: "array",
  notOnBranch: "array",
  reason: "null",
  recovered: "array",
  root: "string",
  run: "string",
  startedAt: "string",
  state: "string",
  tasks: "array",
  tip: "string",
  version: "number",
  waitingOn: "array",
  warnings: "array",
  workers: "number",
};
const TASK_TYPES: Record<string, string[]> = {
  action: ["null", "object"],
  branch: ["null", "string"],
  changed: ["boolean"],
  commit: ["null", "string"],
  design: ["null", "string"],
  id: ["string"],
  outcome: ["string"],
  reason: ["null", "string"],
  stage: ["null", "string"],
  worker: ["null", "object"],
  worktree: ["null", "string"],
};

function kind(value: unknown): string {
  if (value === null) return "null";
  return Array.isArray(value) ? "array" : typeof value;
}

async function report(options: AriOptions = {}): Promise<{ exitCode: number; stdout: string; parsed: unknown }> {
  const result = await ari(repo, ["run", "--report", "--json"], options);
  return { exitCode: result.exitCode, parsed: JSON.parse(result.stdout), stdout: result.stdout };
}

async function suggestions(options: AriOptions = {}): Promise<{ text: string; rows: Suggestion[] }> {
  const result = await ari(repo, ["--help", "--json"], options);
  expect(result.exitCode).toBe(0);
  return { rows: (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions, text: result.stdout };
}

function refusingHook(): void {
  const hooks = join(repo.root, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, "pre-commit"), REFUSE_HOOK);
  chmodSync(join(hooks, "pre-commit"), EXECUTABLE_MODE);
}

describe("ari run --report", () => {
  test("prints the newest report with every documented key, from the launch checkout and a task worktree", async () => {
    queueAgent(repo, `${WRITE_OWN_FILE}; if [ "$id" = b ]; then ari task b --block "Which API?"; fi`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);
    const run = await runAll(repo);

    const launch = await report();
    const inWorktree = await report({ cwd: worktreeOf(repo, "b") });

    expect(launch.exitCode).toBe(0);
    expect(inWorktree.stdout).toBe(launch.stdout);
    expect(launch.parsed).toEqual(run.report);
    const document = launch.parsed as Record<string, unknown>;
    for (const [key, type] of Object.entries(REPORT_TYPES)) expect([key, kind(document[key])]).toEqual([key, type]);
    for (const task of run.report.tasks) {
      for (const [key, types] of Object.entries(TASK_TYPES)) {
        expect(types).toContain(kind((task as Record<string, unknown>)[key]));
      }
    }
    expect(taskOf(run.report, "b").action).toEqual({
      command: 'ari approve b --answer "<answer>"',
      cwd: worktreeOf(repo, "b"),
    });
  });

  test("shows the current task as running while a run is going", async () => {
    const release = join(repo.parent, "release");
    queueAgent(repo, `until [ -e '${release}' ]; do sleep 0.1; done; ${WRITE_OWN_FILE}`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    const child = spawnAri(repo, ["run", "--all", "--json"]);
    try {
      let seen: QueueReport | null = null;
      for (let poll = 0; poll < POLLS && seen === null; poll++) {
        await Bun.sleep(POLL_MS);
        const shown = await ari(repo, ["run", "--report", "--json"]);
        if (shown.exitCode !== 0) continue;
        const parsed = JSON.parse(shown.stdout) as QueueReport;
        if (parsed.tasks.some((task) => task.id === "a")) seen = parsed;
      }
      expect(seen?.state).toBe("running");
      expect(seen === null ? null : taskOf(seen, "a").outcome).toBe("running");
    } finally {
      writeFileSync(release, "");
      await child.exited;
    }
    expect(child.exitCode).toBe(0);
  });

  test("says how to make a report when none exists", async () => {
    const result = await ari(repo, ["run", "--report", "--json"]);

    expect(result.exitCode).toBe(1);
    expect((JSON.parse(result.stdout) as ErrorDocument).error.hint).toBe("Run 'ari run --all' first");
  });

  test.each([
    [["--all", "--task", "x"], "Run 'ari run --all' or 'ari run --task <id>'"],
    [["--report", "--all"], "Run 'ari run --report'"],
    [["--report", "--agent", "x"], "Run 'ari run --report'"],
    [["--report", "--task", "x"], "Run 'ari run --report'"],
  ])("refuses ari run %p as a usage error", async (argv, hint) => {
    const result = await ari(repo, ["run", ...argv, "--json"]);

    expect(result.exitCode).toBe(2);
    expect((JSON.parse(result.stdout) as ErrorDocument).error.hint).toBe(hint);
  });

  test("refuses --all inside a run and inside a task worktree", async () => {
    queueAgent(repo, 'ari task "$id" --block "Wait"');
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    await runAll(repo);

    const inside = await runAllRefused(repo, { ARI_RUN: "20261209T000000000Z" });
    const worktree = await ari(repo, ["run", "--all", "--json"], { cwd: worktreeOf(repo, "a") });

    expect(inside.error._tag).toBe("InsideRun");
    expect(worktree.exitCode).toBe(1);
    const error = (JSON.parse(worktree.stdout) as ErrorDocument).error;
    expect(error._tag).toBe("RunInTaskWorktree");
    expect(error.hint).toBe(`Run it in ${repo.root}`);
  });

  test("keeps the newest 20 reports", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    const reports = join(runDirectory(repo), "reports");
    mkdirSync(reports, { recursive: true });
    for (let index = 0; index < OLDER_REPORTS; index++) {
      writeFileSync(join(reports, `2020010${Math.floor(index / 10)}T00000000${index % 10}Z.json`), "{}");
    }

    const run = await runAll(repo);

    const kept = readdirSync(reports).sort();
    expect(kept).toHaveLength(KEPT_REPORTS);
    expect(kept.at(-1)).toBe(`${run.report.run}.json`);
    expect(kept[0]).toBe("20200100T000000006Z.json");
  });
});

describe("the suggestion row of the last run", () => {
  test("names ari run --report while a task waits for a person, with stable bytes", async () => {
    queueAgent(repo, 'ari task "$id" --block "Which API?"');
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    await runAll(repo);
    const broken = join(repo.parent, "broken-git");
    mkdirSync(broken, { recursive: true });
    writeFileSync(join(broken, "git"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(broken, "git"), EXECUTABLE_MODE);

    const first = await suggestions();
    const second = await suggestions();
    const failing = await suggestions({ env: { PATH: `${broken}:${process.env.PATH ?? ""}` } });
    const common = await suggestions({ env: { GIT_COMMON_DIR: join(repo.root, ".git") } });

    expect(first.rows).toContainEqual({
      command: "ari run --report",
      reason: "1 task(s) of the last run wait for a person",
    });
    expect(second.text).toBe(first.text);
    expect(failing.text).toBe(first.text);
    expect(common.rows.map((row) => row.command)).not.toContain("ari run --report");
  });
});

describe("the duplicate guard", () => {
  test("hides a task done on the integration branch and refuses to start it here", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    expect((await runAll(repo)).exitCode).toBe(0);

    const next = await ariJson<{ task: string | null }>(repo, ["next"]);
    const start = await ari(repo, ["task", "a", "--start", "--json"]);

    expect(next.task).not.toBe("a");
    expect(start.exitCode).toBe(1);
    const error = (JSON.parse(start.stdout) as ErrorDocument).error;
    expect(error._tag).toBe("TaskDoneOnBranch");
    expect(error.hint).toBe("Merge ari/integration into this branch first; 'ari run --report' shows the run");
  });

  test("hides a task whose lease waits for integration and names its worktree", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    refusingHook();
    const run = await runAll(repo);
    expect(taskOf(run.report, "a").outcome).toBe("integration");

    const next = await ariJson<{ task: string | null }>(repo, ["next"]);
    const start = await ari(repo, ["task", "a", "--start", "--json"]);

    expect(next.task).not.toBe("a");
    expect(start.exitCode).toBe(1);
    const error = (JSON.parse(start.stdout) as ErrorDocument).error;
    expect(error._tag).toBe("TaskHeldElsewhere");
    expect(error.message).toContain(worktreeOf(repo, "a"));
    expect(existsSync(join(runDirectory(repo), "tasks", "a.json"))).toBe(true);
    expect(readFileSync(join(runDirectory(repo), "tasks", "a.json"), "utf8")).toContain('"integration"');
  });
});

import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { RunReport } from "../helpers/run";
import {
  basicContract,
  type QueueAgent,
  queueAgent,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const EXECUTABLE_MODE = 0o755;
const SECOND_STAGE = "Current stage: second.";
const FIRST_FAILURE = "'ari done' failed (attempt 1 of 2)";
const TWO_STAGE_PACK = [
  "name: twice",
  "description: Two stages with the same passing gates",
  "stages:",
  "  - name: first",
  "    instruction: Do the first part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "  - name: second",
  "    instruction: Do the second part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

type Shim = { directory: string; killed: string };

function killAfterRecord(recordPattern: string): Shim {
  const directory = join(repo.parent, "settle-shim");
  const killed = join(repo.parent, "settle-killed");
  const lease = join(runDirectory(repo), "tasks", "a.json");
  const real = Bun.which("git") ?? "git";
  mkdirSync(directory, { recursive: true });
  const exited = `grep -Eq '"exited": ?true' '${lease}' 2>/dev/null`;
  const recorded = `grep -Eq '${recordPattern}' "$(pwd)/.ari/tasks/a.json" 2>/dev/null`;
  const script = [
    "#!/bin/sh",
    'case "$*" in',
    `  *write-tree*) if [ ! -e '${killed}' ] && ${exited} && ${recorded}; then : > '${killed}'; kill -9 $PPID; exit 1; fi ;;`,
    "esac",
    `exec '${real}' "$@"`,
    "",
  ].join("\n");
  writeFileSync(join(directory, "git"), script);
  chmodSync(join(directory, "git"), EXECUTABLE_MODE);
  return { directory, killed };
}

async function killedRun(shim: Shim): Promise<void> {
  const child = spawnAri(repo, ["run", "--all", "--json"], {
    env: { PATH: `${shim.directory}:${process.env.PATH ?? ""}` },
  });
  await child.exited;
  expect(existsSync(shim.killed)).toBe(true);
  expect(child.signalCode).toBe("SIGKILL");
}

async function twoStageTask(script: string): Promise<QueueAgent> {
  repo.write(".ari/packs/twice.yaml", TWO_STAGE_PACK);
  const agent = queueAgent(repo, script);
  await repo.commitAll("agent and pack");
  await readyTasks(repo, [basicContract("a", { pack: "twice" })]);
  return agent;
}

function recoveredKinds(report: { recovered: { kind: string }[] }): string[] {
  return report.recovered.map((entry) => entry.kind);
}

describe("a run killed after a turn's result reached the record", () => {
  test("runs a turn in the stage the run's own settle moved to before the task is done", async () => {
    const agent = await twoStageTask(WRITE_OWN_FILE);
    await killedRun(killAfterRecord('"stage": ?1'));
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(recoveredKinds(next.report)).not.toContain("turn-settled");
    expect(recoveredKinds(next.report)).toContain("turn-recorded");
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(agent.turns().length).toBe(turns + 1);
    expect(agent.prompts()[turns]).toContain(SECOND_STAGE);
  });

  test("runs a turn in the new stage when a worker process resumes the task", async () => {
    const agent = await twoStageTask(WRITE_OWN_FILE);
    await killedRun(killAfterRecord('"stage": ?1'));
    const turns = agent.turns().length;

    const next = await runAll(repo, { args: ["--workers", "2"] });

    expect(recoveredKinds(next.report)).not.toContain("turn-settled");
    expect(recoveredKinds(next.report)).toContain("turn-recorded");
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(agent.turns().length).toBe(turns + 1);
    expect(agent.prompts()[turns]).toContain(SECOND_STAGE);
  });

  test("runs a turn in the stage that the agent's own ari done moved to", async () => {
    const agent = await twoStageTask(`${WRITE_OWN_FILE}; ari done >/dev/null 2>&1`);
    await killedRun(killAfterRecord('"stage": ?1'));
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(recoveredKinds(next.report)).not.toContain("turn-settled");
    expect(recoveredKinds(next.report)).toContain("turn-recorded");
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(agent.turns().length).toBeGreaterThan(turns);
    expect(agent.prompts()[turns]).toContain(SECOND_STAGE);
  });

  test("runs a turn in the new stage when ari run takes the task worktree over", async () => {
    const agent = await twoStageTask(WRITE_OWN_FILE);
    await killedRun(killAfterRecord('"stage": ?1'));
    const turns = agent.turns().length;

    const taken = await ari(repo, ["run", "--json"], { cwd: worktreeOf(repo, "a") });

    expect(taken.exitCode).toBe(0);
    const report = JSON.parse(taken.stdout) as RunReport;
    expect(report.outcome).toBe("done");
    expect(report.settles).toEqual([]);
    expect(report.turns.map((turn) => turn.stage)).toEqual(["second"]);
    expect(agent.prompts()[turns]).toContain(SECOND_STAGE);
  });

  test("leads the next turn with the recorded failure instead of spending a second attempt on the same tree", async () => {
    const tried = join(repo.parent, "tried");
    const agent = queueAgent(repo, `if [ -e '${tried}' ]; then ${WRITE_OWN_FILE}; else : > '${tried}'; fi`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a", { budget: { attempts: 2 } })]);
    await killedRun(killAfterRecord('"attempts": ?1'));
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(recoveredKinds(next.report)).not.toContain("turn-settled");
    expect(recoveredKinds(next.report)).toContain("turn-recorded");
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(agent.turns().length).toBe(turns + 1);
    expect(agent.prompts()[turns]).toContain(FIRST_FAILURE);
  });
});

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { startToken } from "../../src/services/process-identity";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import { waitForRecordedGroup } from "../helpers/agent-group";
import { ari, CLI_ENTRY, cliEnv, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig, NO_RETRIES } from "../helpers/run";
import {
  basicContract,
  type ErrorDocument,
  gitShim,
  type QueueAgent,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  runAllRefused,
  runDirectory,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
  writeLeaseFile,
  writeLockFile,
} from "../helpers/run-queue";
import { adoptedInNewestReport, waitFor } from "../helpers/workers";

const SIGKILL = 9;
const LONG_SLEEP_SECONDS = 120;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function agentScript(options: { finish?: string } = {}): string {
  const finish = options.finish ?? WRITE_OWN_FILE;
  return [
    `echo $$ > "${marker("$id.leader")}"`,
    'case "$1" in',
    `  *"was interrupted before ari checked it"*) ${WRITE_OWN_FILE} ;;`,
    `  *) mkdir -p "$id" && echo partial > "$id/partial.txt"; : > "${marker("$id.started")}"; until [ -e '${marker("release")}' ]; do sleep 0.1; done; ${finish} ;;`,
    "esac",
  ].join("\n");
}

function leader(id: string): number {
  return Number(readFileSync(marker(`${id}.leader`), "utf8").trim());
}

async function startedRun(id: string): Promise<Bun.Subprocess<"ignore", "pipe", "pipe">> {
  const child = spawnAri(repo, ["run", "--all", "--json"]);
  await waitFor(() => existsSync(marker(`${id}.started`)), `the agent of ${id}`);
  return child;
}

async function recordedRun(id: string): Promise<Bun.Subprocess<"ignore", "pipe", "pipe">> {
  const child = await startedRun(id);
  await waitForRecordedGroup(repo, id, marker(`${id}.leader`), [child.pid]);
  return child;
}

async function killed(child: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<void> {
  child.kill(SIGKILL);
  await child.exited;
}

function passingThenWaiting(rerun: string): string {
  return [
    `echo $$ > "${marker("$id.leader")}"`,
    `if [ -e '${marker("$id.first")}' ]; then ${rerun}; exit; fi`,
    `: > '${marker("$id.first")}'; ${WRITE_OWN_FILE}; : > "${marker("$id.started")}"`,
    `until [ -e '${marker("release")}' ]; do sleep 0.1; done`,
  ].join("\n");
}

async function vanished(id: string): Promise<void> {
  await killed(await recordedRun(id));
  const group = leader(id);
  process.kill(-group, SIGKILL);
  await waitFor(() => !alive(group), "the killed agent group");
}

async function oneTask(script: string, fields = basicContract("a")): Promise<QueueAgent> {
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

describe("a run that another run holds", () => {
  test("refuses a second run and a person's run, then stops the agent of a killed run and resumes it", async () => {
    const agent = await oneTask(agentScript());
    const child = await recordedRun("a");
    const lease = readFileSync(join(runDirectory(repo), "tasks", "a.json"), "utf8");
    const status = await repo.gitIn(worktreeOf(repo, "a"), "status", "--porcelain");

    const second = await runAllRefused(repo);
    const person = await ari(repo, ["run", "--json"], { cwd: worktreeOf(repo, "a") });

    expect(second.error._tag).toBe("RunInProgress");
    expect(second.error.message).toContain(`pid ${child.pid}`);
    expect(person.exitCode).toBe(1);
    expect((JSON.parse(person.stdout) as ErrorDocument).error._tag).toBe("RunInProgress");
    expect(readFileSync(join(runDirectory(repo), "tasks", "a.json"), "utf8")).toBe(lease);
    expect(await repo.gitIn(worktreeOf(repo, "a"), "status", "--porcelain")).toBe(status);

    await killed(child);
    const group = leader("a");
    expect(alive(group)).toBe(true);
    const turns = agent.turns().length;

    const resumed = await runAll(repo);

    expect(alive(group)).toBe(false);
    expect(kinds(resumed.report)).toContain("agent-stopped");
    expect(taskOf(resumed.report, "a").outcome).toBe("integrated");
    expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
    expect(await repo.git("show", "ari/integration:a/partial.txt")).toBe("partial");
    expect(await attemptsOnBranch("a")).toBe(0);
  });

  test("adopts a task that a person's ari run drives and integrates it once that run ends", async () => {
    const personRelease = marker("person-release");
    await oneTask(
      [
        `echo $$ > "${marker("$id.leader")}"`,
        'case "$1" in',
        `  *"was interrupted before ari checked it"*) : > "${marker("person.started")}"; until [ -e '${personRelease}' ]; do sleep 0.1; done; ${WRITE_OWN_FILE} ;;`,
        `  *) : > "${marker("$id.started")}"; until [ -e '${marker("release")}' ]; do sleep 0.1; done; ${WRITE_OWN_FILE} ;;`,
        "esac",
      ].join("\n"),
    );
    await killed(await recordedRun("a"));
    process.kill(-leader("a"), SIGKILL);
    await waitFor(() => !alive(leader("a")), "the killed agent");
    const person = Bun.spawn([process.execPath, CLI_ENTRY, "run", "--json"], {
      cwd: worktreeOf(repo, "a"),
      env: cliEnv(repo),
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
    await waitFor(() => existsSync(marker("person.started")), "the person's agent");
    expect(readLeaseFile(repo, "a").pid).toBe(person.pid);
    const meanwhile = spawnAri(repo, ["run", "--all", "--json"]);
    try {
      await waitFor(() => adoptedInNewestReport(repo, "a"), "the run to adopt the person's lease");

      writeFileSync(personRelease, "");
      await person.exited;
      await meanwhile.exited;
      const report = JSON.parse(await new Response(meanwhile.stdout).text()) as QueueReport;

      expect(person.exitCode).toBe(0);
      expect(meanwhile.exitCode).toBe(0);
      expect(report.recovered).toContainEqual(expect.objectContaining({ id: "a", kind: "adopted" }));
      expect(report.kept).toEqual([]);
      expect(taskOf(report, "a").outcome).toBe("integrated");
    } finally {
      writeFileSync(personRelease, "");
      writeFileSync(marker("release"), "");
      await person.exited;
      await meanwhile.exited;
    }
  });

  test("skips only the task whose worktree record cannot be read and runs the others", async () => {
    queueAgent(repo, `case "$id" in w) exit 3 ;; esac; ${WRITE_OWN_FILE}`);
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("w")]);
    expect(taskOf((await runAll(repo)).report, "w").outcome).toBe("unavailable");
    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await readyTasks(repo, [basicContract("b")]);
    writeFileSync(join(worktreeOf(repo, "w"), ".ari", "tasks", "w.json"), "{ not json");

    const result = await runAll(repo);

    expect(result.report.state).toBe("finished");
    expect(taskOf(result.report, "b").outcome).toBe("integrated");
    expect(taskOf(result.report, "w").outcome).toBe("skipped");
    expect(result.report.kept.map((entry) => entry.worktree)).toContain(worktreeOf(repo, "w"));
  });

  test("adopts a task that another process took while the queue was busy and takes it back only once it ends", async () => {
    const agent = queueAgent(
      repo,
      `case "$id" in w) exit 3 ;; b) : > "${marker("b.started")}"; until [ -e '${marker("release")}' ]; do sleep 0.1; done ;; esac; ${WRITE_OWN_FILE}`,
    );
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("w")]);
    expect(taskOf((await runAll(repo)).report, "w").outcome).toBe("unavailable");
    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await readyTasks(repo, [basicContract("b")]);
    const turnsInW = agent.turns().filter((turn) => turn.cwd === worktreeOf(repo, "w")).length;
    const person = Bun.spawn(["sleep", String(LONG_SLEEP_SECONDS)], { stdin: "ignore" });
    try {
      const child = await startedRun("b");
      writeLeaseFile(repo, "w", { ...readLeaseFile(repo, "w"), pid: person.pid, start: startToken(person.pid) });
      writeFileSync(marker("release"), "");
      await waitFor(() => adoptedInNewestReport(repo, "w"), "the run to adopt w");

      expect(readLeaseFile(repo, "w").pid).toBe(person.pid);
      expect(agent.turns().filter((turn) => turn.cwd === worktreeOf(repo, "w"))).toHaveLength(turnsInW);

      person.kill(SIGKILL);
      await child.exited;
      const report = JSON.parse(await new Response(child.stdout).text()) as QueueReport;

      expect(taskOf(report, "b").outcome).toBe("integrated");
      expect(report.kept.map((entry) => entry.worktree)).not.toContain(worktreeOf(repo, "w"));
      expect(readLeaseFile(repo, "w").pid).not.toBe(person.pid);
    } finally {
      person.kill(SIGKILL);
      await person.exited;
    }
  });

  test("commits a task that its agent finished after the run died, without a new turn", async () => {
    const agent = await oneTask(agentScript({ finish: `${WRITE_OWN_FILE}; ari done >/dev/null 2>&1` }));
    await killed(await recordedRun("a"));
    const group = leader("a");
    writeFileSync(marker("release"), "");
    await waitFor(() => !alive(group), "the agent to finish");
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(kinds(next.report)).toEqual(expect.arrayContaining(["agent-gone", "committed"]));
    expect(agent.turns()).toHaveLength(turns);
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
  });

  test("leaves a group whose leader died but whose member lives, and goes on once it is empty", async () => {
    const member = marker("a.member");
    const agent = await oneTask(
      `if [ ! -e '${member}' ]; then sleep ${LONG_SLEEP_SECONDS} & echo $! > '${member}'; fi; ${agentScript()}`,
    );
    await killed(await recordedRun("a"));
    const group = leader("a");
    process.kill(group, SIGKILL);
    await waitFor(() => !alive(group), "the leader to die");
    const memberPid = Number(readFileSync(member, "utf8").trim());
    const turns = agent.turns().length;

    const blocked = await runAll(repo);

    expect(blocked.exitCode).toBe(1);
    const task = taskOf(blocked.report, "a");
    expect(task.outcome).toBe("leftover");
    expect(task.reason).toContain(String(group));
    expect(alive(memberPid)).toBe(true);
    expect(agent.turns()).toHaveLength(turns);

    process.kill(memberPid, SIGKILL);
    await waitFor(() => !alive(memberPid), "the member to die");
    const later = await runAll(repo);
    expect(taskOf(later.report, "a").outcome).toBe("integrated");
  });

  test("never signals a pid that another process reuses", async () => {
    await oneTask(agentScript());
    await killed(await recordedRun("a"));
    process.kill(-leader("a"), SIGKILL);
    await waitFor(() => !alive(leader("a")), "the killed agent");
    const stranger = Bun.spawn(["sleep", String(LONG_SLEEP_SECONDS)], { stdin: "ignore" });
    try {
      const lease = readLeaseFile(repo, "a");
      writeLeaseFile(repo, "a", {
        ...lease,
        agent: { exited: false, pgid: stranger.pid, pid: stranger.pid, since: "2026-12-09T00:00:00.000Z", start: "x" },
      });

      const next = await runAll(repo);

      expect(kinds(next.report)).toContain("pid-reused");
      expect(alive(stranger.pid)).toBe(true);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
    } finally {
      stranger.kill(SIGKILL);
    }
  });
});

describe("a turn whose agent group vanished while no run watched it", () => {
  test("does not settle a task whose agent died before finishing its turn, even when its checks already pass", async () => {
    const agent = await oneTask(passingThenWaiting(WRITE_OWN_FILE));
    await vanished("a");
    const group = leader("a");
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(next.report.recovered).toContainEqual({
      detail: `the agent group ${group} ended before its run recorded how the turn ended`,
      id: "a",
      kind: "agent-gone",
    });
    expect(agent.turns()).toHaveLength(turns + 1);
    expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(await attemptsOnBranch("a")).toBe(0);
  });

  test("reruns a vanished turn with the interrupted line when a person's ari run takes its worktree over", async () => {
    const agent = await oneTask(passingThenWaiting(WRITE_OWN_FILE));
    await vanished("a");
    const turns = agent.turns().length;

    const person = await ari(repo, ["run", "--json"], { cwd: worktreeOf(repo, "a") });

    expect(person.exitCode).toBe(0);
    expect(JSON.parse(person.stdout)).toMatchObject({ outcome: "done", settles: [] });
    expect(agent.turns()).toHaveLength(turns + 1);
    expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
  });

  test("ends a vanished turn's task unavailable, then blocked, when its agent dies at once on every rerun", async () => {
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
    const agent = await oneTask(passingThenWaiting("exit 3"));
    await vanished("a");
    const turns = agent.turns().length;

    const unavailable = await runAll(repo);

    expect(taskOf(unavailable.report, "a").outcome).toBe("unavailable");
    expect(agent.turns()).toHaveLength(turns + 1);
    expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);

    const blocked = await runAll(repo);

    const task = taskOf(blocked.report, "a");
    expect(task).toMatchObject({
      action: { command: 'ari approve a --answer "<answer>"', cwd: worktreeOf(repo, "a") },
      outcome: "blocked",
    });
    expect(task.reason).toContain("ended unavailable in 2 runs in a row");
    expect(agent.turns()).toHaveLength(turns + 2);
  });
});

describe("a run that died between steps", () => {
  test("settles a stage whose turn had ended without a new turn", async () => {
    const once = marker("killed-once");
    const lock = '"$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/lock.json"';
    const check = `if [ ! -e '${once}' ]; then : > '${once}'; kill -9 $(sed -n 's/.*"pid": *\\([0-9]*\\).*/\\1/p' ${lock}); sleep 1; fi; ls a/file.txt`;
    const agent = await oneTask(WRITE_OWN_FILE, basicContract("a", { checks: { exists: { run: check } } }));

    const first = await ari(repo, ["run", "--all", "--json"]);
    expect(first.exitCode).not.toBe(0);
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(kinds(next.report)).toContain("turn-settled");
    expect(agent.turns()).toHaveLength(turns);
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
  });

  test("commits a done task that the run left uncommitted", async () => {
    await oneTask(WRITE_OWN_FILE);
    const shim = gitShim(repo, { killOn: "*' add --all'" });

    const first = await ari(repo, ["run", "--all", "--json"], { env: shimmedEnv(repo, shim) });
    expect(first.exitCode).not.toBe(0);

    const next = await runAll(repo);

    expect(kinds(next.report)).toContain("committed");
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
  });

  test("aborts ari's own rebase, reports the conflict, and keeps a person's rebase in progress", async () => {
    const answered = marker("answered");
    await oneTask(`if [ -e '${answered}' ]; then ${WRITE_OWN_FILE}; else ari task "$id" --block "Wait"; fi`);
    const blocked = await runAll(repo);
    expect(taskOf(blocked.report, "a").outcome).toBe("blocked");
    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    repo.write("a/file.txt", "launch\n");
    await repo.commitAll("launch change");
    writeFileSync(answered, "");
    expect((await ari(repo, ["approve", "a", "--answer", "Go"], { cwd: worktreeOf(repo, "a") })).exitCode).toBe(0);
    const shim = gitShim(repo, { killOn: "*' rebase --abort'" });

    const killedRun = await ari(repo, ["run", "--all", "--json"], { env: shimmedEnv(repo, shim) });
    expect(killedRun.exitCode).not.toBe(0);

    const next = await runAll(repo);

    expect(kinds(next.report)).toContain("rebase-aborted");
    const task = taskOf(next.report, "a");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("git rebase");

    const fork = String(readLeaseFile(repo, "a").fork);
    await expect(
      repo.gitIn(worktreeOf(repo, "a"), "rebase", "--quiet", "--onto", "ari/integration", fork),
    ).rejects.toThrow();
    const kept = await runAll(repo);
    const entry = kept.report.kept.find((candidate) => candidate.worktree === worktreeOf(repo, "a"));
    expect(entry?.reason).toContain("git rebase --continue");
    const rebaseDirectory = await repo.gitIn(
      worktreeOf(repo, "a"),
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "rebase-merge",
    );
    expect(existsSync(rebaseDirectory)).toBe(true);
  });

  test("cleans up a task whose commit already reached the branch", async () => {
    await oneTask(WRITE_OWN_FILE);
    const shim = gitShim(repo, { killOn: "*' worktree remove '*" });

    const first = await ari(repo, ["run", "--all", "--json"], { env: shimmedEnv(repo, shim) });
    expect(first.exitCode).not.toBe(0);
    expect(await repo.git("log", "-1", "--format=%s", "ari/integration")).toBe("a");

    const next = await runAll(repo);

    expect(kinds(next.report)).toContain("cleaned-up");
    expect(existsSync(worktreeOf(repo, "a"))).toBe(false);
    expect(await repo.git("branch", "--list", "ari/task/a")).toBe("");
  });
});

describe("the run lock", () => {
  test("takes over a lock of a dead run on this host and refuses one of another host", async () => {
    await oneTask(WRITE_OWN_FILE);
    writeLockFile(repo, { host: hostname(), pid: 999_999 });

    const taken = await runAll(repo);

    expect(kinds(taken.report)).toContain("lock");
    expect(taken.exitCode).toBe(0);

    const path = writeLockFile(repo, { host: "build-host-elsewhere" });
    const refused = await runAllRefused(repo);
    expect(refused.error._tag).toBe("RunInProgress");
    expect(refused.error.message).toContain("build-host-elsewhere");
    expect(refused.error.hint).toContain(path);
  });

  test("stops the agent on SIGINT, writes an interrupted report and resumes the turn next time", async () => {
    const agent = await oneTask(agentScript());
    const child = await startedRun("a");
    const group = leader("a");

    child.kill("SIGINT");
    await child.exited;

    expect(child.exitCode).toBe(130);
    expect(alive(group)).toBe(false);
    expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
    const shown = await ari(repo, ["run", "--report", "--json"]);
    expect((JSON.parse(shown.stdout) as QueueReport).state).toBe("interrupted");
    const turns = agent.turns().length;

    const next = await runAll(repo);

    expect(agent.prompts()[turns]).toContain(INTERRUPTED_LINE);
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(await attemptsOnBranch("a")).toBe(0);
  });
});

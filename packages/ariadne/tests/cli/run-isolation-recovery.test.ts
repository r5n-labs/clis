import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { inTaskWorktree, TASK_UNREADABLE } from "../../src/services/run-queue/task-view";
import { waitForRecordedGroup } from "../helpers/agent-group";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { fixtureLease } from "../helpers/run-ledger";
import {
  basicContract,
  gitShim,
  holdLeaseLock,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WORKTREES,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;
const CONFIG = ".ari/config.json";
const RECORD = ".ari/tasks/a.json";
const PACK = ".ari/packs/zz.yaml";
const A_POINTER = join("worktrees", "a", "ari", "active.json");
const POINTER_AS_DIRECTORY = 'p=$(git rev-parse --git-path ari/active.json); rm -f "$p"; mkdir -p "$p"';
const BREAKERS: [string, string, string][] = [
  ["invalid JSON in its configuration", `echo '{' > ${CONFIG}`, CONFIG],
  ["a directory in place of its configuration", `rm ${CONFIG} && mkdir ${CONFIG}`, CONFIG],
  ["a directory in place of its record", `rm ${RECORD} && mkdir ${RECORD}`, RECORD],
];
const PACK_BREAKERS: [string, string][] = [
  ["a directory in place of a project pack", `mkdir -p ${PACK}`],
  ["a project pack without read permission", `mkdir -p .ari/packs && echo 'name: zz' > ${PACK} && chmod 000 ${PACK}`],
];
const POINTER_BREAKERS: [string, string, string][] = [
  ["a directory in place of its active pointer", POINTER_AS_DIRECTORY, A_POINTER],
  [
    "a directory in place of its record and its active pointer",
    `rm ${RECORD}; mkdir ${RECORD}; ${POINTER_AS_DIRECTORY}`,
    RECORD,
  ],
];
const OPERATION = "probing";
const DESIGN = ".ari/designs/a.md";
const POLL_SECONDS = 0.1;
const BLOCK_A = "ari task a --block 'later'";
const LOCK_MESSAGE = 'Another ari process is still changing the run lease of task "a"';
const ANSWER = 'ari approve a --answer "<answer>"';
const GIT_CANNOT_OPEN = /not a git repository|does not point to a valid repository/;
const UNEXPECTED_EXIT = 2;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const groups: number[] = [];

afterEach(() => {
  for (const pgid of groups.splice(0)) {
    if (alive(pgid)) process.kill(-pgid, "SIGKILL");
  }
});

function file(name: string): string {
  return join(repo.parent, name);
}

function keptReason(report: QueueReport, worktree: string): string {
  const entry = report.kept.find((kept) => kept.worktree === worktree);
  if (entry === undefined) throw new Error(`${worktree} is not kept: ${JSON.stringify(report.kept)}`);
  return entry.reason;
}

function warningsAbout(report: QueueReport, worktree: string): string[] {
  return report.warnings.filter((warning) => warning.includes(worktree));
}

async function agentFor(a: string): Promise<void> {
  queueAgent(repo, `case "$id" in a) ${a} ;; *) ${WRITE_OWN_FILE} ;; esac`);
  await repo.commitAll("agent");
}

async function brokenA(breaker: string, named: string): Promise<string> {
  await agentFor(breaker);
  await readyTasks(repo, [basicContract("a")]);
  const first = await runAll(repo);
  expect(first.report.state).toBe("finished");
  expect(taskOf(first.report, "a").outcome).toBe("skipped");
  expect(taskOf(first.report, "a").reason).toContain(named);
  return worktreeOf(repo, "a");
}

function fileError(code: string, path?: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: fixture`), { code, syscall: "open" }, path === undefined ? {} : { path });
}

async function blockedA(): Promise<void> {
  await agentFor(BLOCK_A);
  await readyTasks(repo, [basicContract("a")]);
  const first = await runAll(repo);
  expect(taskOf(first.report, "a").outcome).toBe("blocked");
  await readyTasks(repo, [basicContract("b")]);
}

describe("a task worktree that cannot be read", () => {
  test.each(BREAKERS)(
    "a turn that leaves %s leaves both runs finished and the other task integrated",
    async (_, breaker, file) => {
      await agentFor(breaker);
      await readyTasks(repo, [basicContract("a")]);
      const worktree = worktreeOf(repo, "a");

      const first = await runAll(repo);

      expect(first.report.state).toBe("finished");
      expect(taskOf(first.report, "a").outcome).toBe("skipped");
      expect(taskOf(first.report, "a").reason).toContain(file);
      const warnings = warningsAbout(first.report, worktree);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toStartWith(`the drafts of the task worktree ${worktree} are left out: `);
      expect(warnings[0]).toContain(file);

      await readyTasks(repo, [basicContract("b")]);
      const second = await runAll(repo);

      expect(second.report.state).toBe("finished");
      expect(taskOf(second.report, "a").outcome).toBe("skipped");
      expect(keptReason(second.report, worktree)).toContain(file);
      expect(taskOf(second.report, "b").outcome).toBe("integrated");
      expect(warningsAbout(second.report, worktree)).toHaveLength(1);
    },
    RUN_TIMEOUT_MS,
  );

  test.each(PACK_BREAKERS)(
    "a turn that leaves %s leaves both runs finished, names the pack and integrates the other task",
    async (_, breaker) => {
      const worktree = await brokenA(breaker, PACK);

      await readyTasks(repo, [basicContract("b")]);
      const second = await runAll(repo);

      expect(second.report.state).toBe("finished");
      expect(keptReason(second.report, worktree)).toContain(PACK);
      expect(readLeaseFile(repo, "a").state).toBe("skipped");
      expect(taskOf(second.report, "b").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test.each(POINTER_BREAKERS)(
    "a turn that leaves %s leaves both runs finished and names the file in every task it stops",
    async (_, breaker, named) => {
      const worktree = await brokenA(breaker, named);

      await readyTasks(repo, [basicContract("b")]);
      const second = await runAll(repo);

      expect(second.report.state).toBe("finished");
      expect(keptReason(second.report, worktree)).toContain(named);
      expect(readLeaseFile(repo, "a").state).toBe("skipped");
      const b = taskOf(second.report, "b");
      expect(b.outcome).toBe("skipped");
      expect(b.reason).toContain(A_POINTER);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "recovery over a broken git link stops the live agent group it can prove, so no second agent starts beside it",
    async () => {
      const first = [
        `echo $$ > '${file("a.leader")}'`,
        'admin=$(git rev-parse --absolute-git-dir); mv "$admin" "$admin.aside"',
        `: > '${file("a.started")}'`,
        `while :; do sleep ${POLL_SECONDS}; done`,
      ].join("; ");
      const again = `if [ -e '${file("a.started")}' ]; then ${WRITE_OWN_FILE}; else ${first}; fi`;
      await agentFor(again);
      await readyTasks(repo, [basicContract("a")]);
      const killed = spawnAri(repo, ["run", "--all", "--json"]);
      await waitFor(() => existsSync(file("a.started")), "a's agent");
      const leader = await waitForRecordedGroup(repo, "a", file("a.leader"), [killed.pid]);
      killed.kill("SIGKILL");
      await killed.exited;
      groups.push(leader);

      const second = await runAll(repo);

      expect(second.report.state).toBe("finished");
      expect(second.report.recovered).toContainEqual(expect.objectContaining({ id: "a", kind: "agent-stopped" }));
      expect(alive(leader)).toBe(false);
      expect(readLeaseFile(repo, "a")).toMatchObject({ agent: null, state: "skipped" });

      const admin = join(repo.root, ".git", "worktrees", "a");
      renameSync(`${admin}.aside`, admin);
      const third = await runAll(repo);

      expect(taskOf(third.report, "a").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a git link that names a deleted administrative directory keeps that worktree and integrates the other task",
    async () => {
      await blockedA();
      const worktree = worktreeOf(repo, "a");
      rmSync(join(repo.root, ".git", "worktrees", "a"), { force: true, recursive: true });

      const second = await runAll(repo);

      expect(second.report.state).toBe("finished");
      const reason = keptReason(second.report, worktree);
      expect(reason).toStartWith(`git rev-parse failed in ${worktree}: `);
      expect(reason).toMatch(GIT_CANNOT_OPEN);
      expect(reason).toContain(ANSWER);
      expect(readLeaseFile(repo, "a").state).toBe("blocked");
      expect(taskOf(second.report, "b").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a turn that deletes its own worktree's administrative directory skips only that task",
    async () => {
      await agentFor('rm -rf "$(git rev-parse --absolute-git-dir)"');
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);

      const result = await runAll(repo);

      expect(result.report.state).toBe("finished");
      const a = taskOf(result.report, "a");
      expect(a.outcome).toBe("skipped");
      expect(a.reason).toMatch(GIT_CANNOT_OPEN);
      expect(a.reason).toContain(worktreeOf(repo, "a"));
      expect(taskOf(result.report, "b").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a blocked lease whose lock a live process holds stays blocked and kept, and the other task is integrated",
    async () => {
      await blockedA();
      const before = readLeaseFile(repo, "a");
      const holder = holdLeaseLock(repo, "a");
      try {
        const second = await runAll(repo);

        expect(second.report.state).toBe("finished");
        const reason = keptReason(second.report, worktreeOf(repo, "a"));
        expect(reason).toContain(LOCK_MESSAGE);
        expect(reason).toContain(ANSWER);
        expect(readLeaseFile(repo, "a")).toEqual(before);
        expect(taskOf(second.report, "b").outcome).toBe("integrated");
      } finally {
        holder.kill();
      }
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a creating lease whose worktree git fails to remove is skipped and kept, and the other task is integrated",
    async () => {
      await agentFor(WRITE_OWN_FILE);
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);
      const worktree = worktreeOf(repo, "a");
      const fork = await repo.git("rev-parse", "HEAD");
      await repo.git("worktree", "add", "--quiet", "-b", "ari/task/a", join(WORKTREES, "a"), fork);
      fixtureLease(repo, "a", { fork, state: "creating" });
      const shim = gitShim(repo, {
        answer: { args: `worktree remove ${worktree}`, cwd: repo.root, exitCode: UNEXPECTED_EXIT },
      });

      const result = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(result.report.state).toBe("finished");
      expect(keptReason(result.report, worktree)).toStartWith(`git worktree failed in ${repo.root}: `);
      expect(readLeaseFile(repo, "a")).toMatchObject({ action: null, state: "skipped" });
      expect(taskOf(result.report, "b").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a file error while ari works on one task", () => {
  test("stops that task as unreadable and names a file of its worktree, its git state or an active pointer", async () => {
    const worktree = await linkedWorktrees();
    const journal = join(repo.root, ".git", "worktrees", "a", "ari", "journal", "a.jsonl");
    const pointer = join(repo.root, ".git", "worktrees", "b", "ari", "active.json");

    await expect(work(worktree, fileError("EACCES", join(worktree, DESIGN)))).rejects.toMatchObject({
      _tag: TASK_UNREADABLE,
      message: expect.stringContaining(`${OPERATION} cannot access ${DESIGN} in ${worktree}: EACCES`),
    });
    await expect(work(worktree, fileError("EACCES", journal))).rejects.toMatchObject({
      _tag: TASK_UNREADABLE,
      message: expect.stringContaining(`${OPERATION} cannot access ${journal} in ${worktree}: EACCES`),
    });
    await expect(work(worktree, fileError("EACCES", pointer))).rejects.toMatchObject({
      _tag: TASK_UNREADABLE,
      message: expect.stringContaining(`${OPERATION} cannot access ${pointer} in ${worktree}: EACCES`),
    });
    await expect(work(worktree, fileError("EISDIR"))).rejects.toMatchObject({
      _tag: TASK_UNREADABLE,
      message: expect.stringContaining(`${OPERATION} cannot access a file in ${worktree}: EISDIR`),
    });
  });

  test("leaves a file error of the run or elsewhere, and an error that is not a file error, as they were", async () => {
    const worktree = await linkedWorktrees();
    const ledger = fileError("EACCES", join(repo.root, ".git", "ari", "run", "turns", "a.jsonl"));
    const elsewhere = fileError("EACCES", join(repo.parent, "elsewhere.json"));
    const programming = new TypeError("a programming error");

    await expect(work(worktree, ledger)).rejects.toBe(ledger);
    await expect(work(worktree, elsewhere)).rejects.toBe(elsewhere);
    await expect(work(worktree, programming)).rejects.toBe(programming);
  });

  test("leaves an error that is not a file error as it was while a file of the task cannot be read", async () => {
    const worktree = await linkedWorktrees();
    rmSync(join(worktree, CONFIG), { force: true });
    mkdirSync(join(worktree, CONFIG));
    const programming = new TypeError("a programming error");

    await expect(work(worktree, programming)).rejects.toBe(programming);
    await expect(work(worktree, fileError("EISDIR"))).rejects.toMatchObject({
      _tag: TASK_UNREADABLE,
      message: expect.stringContaining(`${OPERATION} cannot read ${CONFIG} in ${worktree}`),
    });
  });
});

async function linkedWorktrees(): Promise<string> {
  for (const id of ["a", "b"])
    await repo.git("worktree", "add", "--quiet", "-b", `ari/task/${id}`, join(WORKTREES, id));
  return worktreeOf(repo, "a");
}

function work(worktree: string, error: unknown): Promise<never> {
  return inTaskWorktree(worktree, "a", OPERATION, () => Promise.reject(error));
}

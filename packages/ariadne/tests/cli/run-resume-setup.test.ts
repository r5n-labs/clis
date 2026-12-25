import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRefused } from "../../src/services/run-queue/kept";
import type { Kept } from "../../src/services/run-queue/report-schema";
import { restoreSetupOutput, setupSnapshot } from "../../src/services/run-queue/setup-cleanup";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { UNTRUSTED } from "../helpers/review";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  gitShim,
  leaseFiles,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
  writeLeaseFile,
} from "../helpers/run-queue";

const RUN_TIMEOUT_MS = 120_000;
const NO_ACCESS = 0o000;
const OPEN_DIRECTORY = 0o755;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

async function withSetup(setup: string[][]): Promise<void> {
  queueAgent(repo, WRITE_OWN_FILE);
  editConfig(repo, (config) => {
    config.run = { setup };
  });
  await repo.commitAll("agent and setup");
}

function keptReason(report: QueueReport, worktree: string): string {
  const entry = report.kept.find((candidate) => candidate.worktree === worktree);
  if (entry === undefined) throw new Error(`${worktree} is not kept: ${JSON.stringify(report.kept)}`);
  return entry.reason;
}

describe("restoreSetupOutput", () => {
  test("undoes only the files, links and unstaged changes that appeared after the snapshot, and no directory", async () => {
    repo.write("tracked.txt", "tracked\n");
    repo.write("gone.txt", "gone\n");
    repo.write("lost/gone.txt", "lost\n");
    await repo.commitAll("tracked files");
    repo.write("before.txt", "there before\n");
    const before = await setupSnapshot(repo.root);
    if (before === null) throw new Error("the snapshot failed");
    repo.write("junk.txt", "junk\n");
    repo.write("deep/new.txt", "new\n");
    symlinkSync("README.md", join(repo.root, "link"));
    repo.write("tracked.txt", "changed\n");
    rmSync(join(repo.root, "gone.txt"));
    rmSync(join(repo.root, "lost"), { force: true, recursive: true });
    repo.write("before.txt", "changed later\n");
    await repo.git("init", "-q", "nested");

    const problem = await restoreSetupOutput(repo.root, before);

    expect(problem).toBeNull();
    for (const path of ["junk.txt", "deep/new.txt"]) expect(existsSync(join(repo.root, path))).toBe(false);
    expect(lstatSync(join(repo.root, "link"), { throwIfNoEntry: false })).toBeUndefined();
    expect(repo.read("tracked.txt")).toBe("tracked\n");
    expect(repo.read("gone.txt")).toBe("gone\n");
    expect(repo.read("lost/gone.txt")).toBe("lost\n");
    expect(repo.read("before.txt")).toBe("changed later\n");
    expect(existsSync(join(repo.root, "deep"))).toBe(true);
    expect(existsSync(join(repo.root, "nested", ".git"))).toBe(true);
  });
});

describe("keepRefused", () => {
  test("lists a worktree although a locked worktree of the repository cannot be read", async () => {
    const shut = join(repo.parent, "shut");
    const other = join(shut, "other");
    const mine = join(repo.parent, "mine");
    mkdirSync(shut);
    await repo.git("worktree", "add", "--quiet", "--detach", other);
    await repo.git("worktree", "lock", other);
    await repo.git("worktree", "add", "--quiet", "--detach", mine);
    const kept: Kept[] = [];
    chmodSync(shut, NO_ACCESS);
    try {
      await keepRefused({ kept, root: repo.root }, mine, "refused");
    } finally {
      chmodSync(shut, OPEN_DIRECTORY);
    }

    expect(kept).toEqual([
      {
        reason: `refused; remove the worktree with 'git worktree remove --force ${mine}' in ${repo.root}, then run 'ari run --all' again`,
        worktree: mine,
      },
    ]);
  });
});

describe("a run.setup that fails or leaves changes in a new worktree", () => {
  test(
    "removes what setup wrote and the worktree, and integrates the task once a person fixes run.setup",
    async () => {
      await withSetup([["sh", "-c", "echo x > junk.txt"]]);
      await readyTasks(repo, [basicContract("k")]);

      const first = await runAll(repo);

      const skipped = taskOf(first.report, "k");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain("junk.txt");
      expect(existsSync(worktreeOf(repo, "k"))).toBe(false);
      expect(leaseFiles(repo)).toEqual([]);
      expect(first.report.kept).toEqual([]);
      editConfig(repo, (config) => {
        config.run = { setup: [] };
      });
      await repo.commitAll("fix run.setup");

      const second = await runAll(repo);

      expect(second.exitCode).toBe(0);
      expect(taskOf(second.report, "k").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "cleans up and removes a worktree that waited for trust when its first setup fails, so the task starts afresh with the trust its commands gained",
    async () => {
      const fixed = marker("setup-fixed");
      await withSetup([["sh", "-c", `[ -e '${fixed}' ] || { echo junk > setup-junk.txt; exit 3; }`]]);
      expect((await ari(repo, ["approve", "--config", "--yes"], { env: UNTRUSTED })).exitCode).toBe(0);
      await repo.git("switch", "--quiet", "-c", "other");
      queueAgent(repo, `${WRITE_OWN_FILE}; true`);
      await readyTasks(repo, [basicContract("b")]);
      const ahead = (await repo.git("rev-parse", "HEAD")).trim();
      await repo.git("switch", "--quiet", "main");
      await repo.git("update-ref", "refs/heads/ari/integration", ahead);
      const worktree = worktreeOf(repo, "b");
      const waitsForTrust = { action: { command: "ari approve --config", cwd: worktree }, outcome: "waiting" };
      expect(taskOf((await runAll(repo, { env: UNTRUSTED })).report, "b")).toMatchObject(waitsForTrust);
      expect((await ari(repo, ["approve", "--config", "--yes"], { cwd: worktree, env: UNTRUSTED })).exitCode).toBe(0);

      const second = await runAll(repo, { env: UNTRUSTED });

      const skipped = taskOf(second.report, "b");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain("exited with 3");
      expect(existsSync(worktree)).toBe(false);
      expect(leaseFiles(repo)).toEqual([]);
      expect(second.report.kept).toEqual([]);
      writeFileSync(fixed, "");

      const third = await runAll(repo, { env: UNTRUSTED });

      expect(taskOf(third.report, "b").outcome).toBe("integrated");
      expect(await repo.git("ls-tree", "--name-only", "ari/integration", "setup-junk.txt")).toBe("");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "restores a tracked file that a failing setup changed and removes the worktree",
    async () => {
      await withSetup([["sh", "-c", "echo changed >> README.md; exit 4"]]);
      await readyTasks(repo, [basicContract("k")]);

      const result = await runAll(repo);

      const skipped = taskOf(result.report, "k");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain("run.setup[0]");
      expect(skipped.reason).toContain("exited with 4");
      expect(existsSync(worktreeOf(repo, "k"))).toBe(false);
      expect(leaseFiles(repo)).toEqual([]);
      expect(result.report.kept).toEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps the worktree of a setup that made an embedded repository on every run, with its paths and command, while the other task is integrated",
    async () => {
      await withSetup([["sh", "-c", 'if [ "$(basename "$PWD")" = n ]; then git init -q nested; fi']]);
      await readyTasks(repo, [basicContract("n"), basicContract("o")]);
      const worktree = worktreeOf(repo, "n");

      const first = await runAll(repo);

      expect(first.report.state).toBe("finished");
      expect(taskOf(first.report, "o").outcome).toBe("integrated");
      for (const result of [first, await runAll(repo)]) {
        expect(result.report.state).toBe("finished");
        expect(taskOf(result.report, "n")).toMatchObject({ action: null, outcome: "skipped" });
        expect(taskOf(result.report, "n").reason).toContain("nested/");
        const reason = keptReason(result.report, worktree);
        expect(reason).toContain("it holds changes in nested/; keep what you need, then remove the worktree with");
        expect(reason).toContain(`'git worktree remove --force ${worktree}' in ${repo.root}`);
        expect(existsSync(join(worktree, "nested", ".git"))).toBe(true);
      }
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps a creating lease that git will not remove with its paths and command, then restarts the task once a person cleans it up",
    async () => {
      const made = marker("nested-made");
      await withSetup([["sh", "-c", `if [ ! -e '${made}' ]; then : > '${made}'; git init -q nested; fi`]]);
      await readyTasks(repo, [basicContract("c")]);
      const worktree = worktreeOf(repo, "c");
      expect(taskOf((await runAll(repo)).report, "c").outcome).toBe("skipped");
      writeLeaseFile(repo, "c", { ...readLeaseFile(repo, "c"), action: null, reason: null, state: "creating" });

      const second = await runAll(repo);

      expect(readLeaseFile(repo, "c").state).toBe("skipped");
      expect(taskOf(second.report, "c").outcome).toBe("skipped");
      const reason = keptReason(second.report, worktree);
      expect(reason).toContain("it holds changes in nested/");
      expect(reason).toContain(`'git worktree remove --force ${worktree}' in ${repo.root}`);
      await repo.git("worktree", "lock", worktree);

      const third = await runAll(repo);

      expect(keptReason(third.report, worktree)).toContain(`'git worktree unlock ${worktree}'`);
      expect(existsSync(worktree)).toBe(true);
      rmSync(join(worktree, "nested"), { force: true, recursive: true });
      await repo.git("worktree", "unlock", worktree);

      const fourth = await runAll(repo);

      expect(fourth.report.recovered).toContainEqual(expect.objectContaining({ id: "c", kind: "restarted" }));
      expect(taskOf(fourth.report, "c").outcome).toBe("integrated");
      expect(fourth.exitCode).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("an integrated task whose worktree git will not remove", () => {
  test(
    "is kept with its paths and command, and its lease says that it was integrated",
    async () => {
      await withSetup([]);
      await readyTasks(repo, [basicContract("k")]);
      const worktree = worktreeOf(repo, "k");
      const shim = gitShim(repo, { killOn: "*' worktree remove '*" });
      const killed = await ari(repo, ["run", "--all", "--json"], { env: shimmedEnv(repo, shim) });
      expect(killed.exitCode).not.toBe(0);
      expect(await repo.git("log", "-1", "--format=%s", "ari/integration")).toBe("k");
      writeFileSync(join(worktree, "junk.txt"), "junk\n");

      const result = await runAll(repo);

      expect(result.report.recovered).toContainEqual(expect.objectContaining({ id: "k", kind: "cleaned-up" }));
      expect(taskOf(result.report, "k").reason).toContain("integrated, but ");
      expect(keptReason(result.report, worktree)).toContain("it holds changes in junk.txt");
      expect(existsSync(join(worktree, "junk.txt"))).toBe(true);
    },
    RUN_TIMEOUT_MS,
  );
});

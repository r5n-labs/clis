import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stableStringify } from "../../src/domain/json";
import { canonical, runPaths } from "../../src/services/run-queue/paths";
import {
  FIRST_PASS,
  STATE_CHANGED,
  UNAVAILABLE_DUE,
  UNAVAILABLE_RETRY_MS,
  watchLoop,
} from "../../src/services/run-watch/loop";
import { passArgv } from "../../src/services/run-watch/pass";
import { MISSING, signatureLines, watchSignature } from "../../src/services/run-watch/signature";
import { runtimeFlags } from "../../src/services/run-worker-process";
import { readConfig } from "../../src/services/store";
import { writeTrustRecord } from "../../src/services/trust/record";
import { trustStatus } from "../../src/services/trust/status";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
  writeLeaseFile,
} from "../helpers/run-queue";
import {
  allReports,
  fakeWatch,
  IDLE_PREFIX,
  reportCount,
  reportPass,
  STOPPED,
  startWatch,
  taskEntry,
} from "../helpers/run-watch";
import { waitFor } from "../helpers/workers";

const INTERVAL_SECONDS = 5;
const MS_PER_SECOND = 1000;
const IDLE_CHECKS = 3;
const WATCH_TIMEOUT_MS = 120_000;
const SIGTERM_EXIT = 143;
const DEAD_PID = 999_999;
const LEASED = "leased";
const QUIET_MS = (INTERVAL_SECONDS + 2) * MS_PER_SECOND;
const DEFAULT_INTERVAL_MS = 60 * MS_PER_SECOND;
const UNAVAILABLE_WAITS = UNAVAILABLE_RETRY_MS / DEFAULT_INTERVAL_MS;
const BLOCKER = `case "$id" in held) ari task held --block "Which way?" ;; *) ${WRITE_OWN_FILE} ;; esac`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function idle(): ReturnType<typeof reportPass> {
  return reportPass();
}

function worked(): ReturnType<typeof reportPass> {
  return reportPass({ tasks: [taskEntry("a", "waiting", 1)] });
}

describe("each pass of ari run --all --watch", () => {
  test("is the same executable started as ari run --all --json with its runtime flags and the given options", () => {
    const argv = passArgv({ agent: "queue", model: "m-1", workers: 2 });

    expect(argv).toEqual([
      process.execPath,
      ...runtimeFlags(process.execArgv),
      process.argv[1] ?? "",
      "run",
      "--all",
      "--json",
      "--agent",
      "queue",
      "--model",
      "m-1",
      "--workers",
      "2",
    ]);
    expect(passArgv({}).slice(-3)).toEqual(["run", "--all", "--json"]);
  });

  test(
    "is an ordinary run: the watch holds no lock or lease between passes, a person's own run neither waits nor adopts, and new work starts a pass",
    async () => {
      queueAgent(repo, BLOCKER);
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("held")]);
      const watch = startWatch(repo, ["--interval", String(INTERVAL_SECONDS)]);

      await watch.waitForStderr(IDLE_PREFIX);
      expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
      const lease = readLeaseFile(repo, "held");
      expect(lease.state).toBe("blocked");
      expect(alive(Number(lease.pid))).toBe(false);
      expect(alive(watch.child.pid)).toBe(true);

      const own = await runAll(repo);
      expect(own.exitCode).toBe(1);
      expect(own.report.state).toBe("finished");
      expect(own.report.recovered.filter((entry) => entry.kind === "adopted")).toEqual([]);
      expect(taskOf(own.report, "held").outcome).toBe("blocked");

      await readyTasks(repo, [basicContract("late")]);
      await waitFor(
        () =>
          allReports(repo).some((report) =>
            report.tasks.some((task) => task.id === "late" && task.outcome === "integrated"),
          ),
        "a pass that integrates late",
      );

      watch.child.kill("SIGTERM");
      const ended = await watch.ended();
      expect(ended.exitCode).toBe(SIGTERM_EXIT);
      expect(ended.stdout).toBe("");
      expect(ended.stderr).toContain("ari run: watch pass 1 (first pass)");
    },
    WATCH_TIMEOUT_MS,
  );

  test(
    "leaves an unchanged state alone: no new pass and no new report",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      await repo.commitAll("agent");
      const watch = startWatch(repo, ["--interval", String(INTERVAL_SECONDS)]);
      await watch.waitForStderr(IDLE_PREFIX);
      const reports = reportCount(repo);

      await Bun.sleep(QUIET_MS);

      expect(reportCount(repo)).toBe(reports);
      expect(watch.stderr().split("ari run: watch pass ").length - 1).toBe(2);
      watch.child.kill("SIGTERM");
      expect((await watch.ended()).exitCode).toBe(SIGTERM_EXIT);
    },
    WATCH_TIMEOUT_MS,
  );
});

describe("the watch loop", () => {
  test("starts no pass while the signature is unchanged and reads it once per check", async () => {
    const fake = fakeWatch([idle()], { waits: IDLE_CHECKS });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(1);
    expect(fake.reads()).toBe(2 + 1 + IDLE_CHECKS);
    expect(fake.waits).toEqual(Array(IDLE_CHECKS).fill(DEFAULT_INTERVAL_MS));
    expect(fake.lines.filter((line) => line.startsWith("watching;"))).toEqual(["watching; next check in 60s"]);
  });

  test("starts a pass when the signature changes after a pass that did no work", async () => {
    const fake = fakeWatch([idle(), idle()], {
      onWait: (count) => {
        if (count === 1) fake.setSignature("a person committed a task");
      },
      waits: 2,
    });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(2);
    expect(fake.lines).toContain(`watch pass 1 (${FIRST_PASS})`);
    expect(fake.lines).toContain(`watch pass 2 (${STATE_CHANGED})`);
  });

  test("absorbs what a pass without work changed, such as recovery rewriting leases", async () => {
    const fake = fakeWatch(
      [
        () => {
          fake.setSignature("leases rewritten");
          return reportPass({ tasks: [taskEntry("a", "unavailable", 1)] });
        },
      ],
      { waits: 2 },
    );

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(1);
  });

  test("follows a pass that did work with one more pass, which sees what changed meanwhile, and then rests", async () => {
    const fake = fakeWatch(
      [
        () => {
          fake.setSignature("the pass moved the branch");
          return worked();
        },
        idle(),
      ],
      { waits: 2 },
    );

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(2);
    expect(fake.lines).toContain(`watch pass 2 (${STATE_CHANGED})`);
    expect(fake.waits).toHaveLength(2);
  });

  test("counts an integrated task and a settled turn as work, but not an unavailable one", async () => {
    const integrated = reportPass({ tasks: [taskEntry("a", "integrated", 0)] });
    const settled = reportPass({ recovered: [{ detail: "settled", id: "a", kind: "turn-settled" }] });
    for (const result of [integrated, settled]) {
      const fake = fakeWatch(
        [
          () => {
            fake.setSignature("changed by the pass");
            return result;
          },
          idle(),
        ],
        { waits: 1 },
      );
      await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);
      expect(fake.starts).toHaveLength(2);
    }
  });

  test("retries unavailable tasks alone only 15 minutes after the pass that left them", async () => {
    const unavailable = reportPass({ tasks: [taskEntry("a", "unavailable", 1)] });
    const fake = fakeWatch([unavailable, idle()], { waits: UNAVAILABLE_WAITS + 1 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(2);
    const [first, second] = fake.starts;
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBe(UNAVAILABLE_RETRY_MS);
    expect(fake.lines).toContain(`watch pass 2 (${UNAVAILABLE_DUE})`);
  });

  test("reads the merge base instead of HEAD while the last report said diverged", async () => {
    const fake = fakeWatch([reportPass({ diverged: true })], { waits: 1 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.divergedReads).toEqual([false, true, true, true]);
  });

  test("prints one summary line per pass with each person action", async () => {
    const waiting = {
      ...taskEntry("a", "waiting", 1),
      action: { command: "ari approve a", cwd: "/work/project/.ari-worktrees/a" },
    };
    const fake = fakeWatch([reportPass({ tasks: [waiting, taskEntry("b", "integrated", 1)] })], { waits: 0 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.lines).toEqual([
      `watch pass 1 (${FIRST_PASS})`,
      "watch pass 1: run 20261211T100000000Z finished, 1 waiting, 1 integrated",
      "In /work/project/.ari-worktrees/a: ari approve a",
      "watching; next check in 60s",
    ]);
  });
});

describe("the watch signature", () => {
  async function signature(diverged = false): Promise<string> {
    const root = canonical(repo.root);
    return watchSignature({ branch: "ari/integration", diverged, paths: await runPaths(root), root });
  }

  async function lines(): Promise<string[]> {
    const root = canonical(repo.root);
    return signatureLines({ branch: "ari/integration", diverged: false, paths: await runPaths(root), root });
  }

  async function leasedWorktree(): Promise<string> {
    const worktree = join(repo.parent, "wt", LEASED);
    await repo.git("worktree", "add", "--quiet", "-b", `ari/task/${LEASED}`, worktree);
    writeLeaseFile(repo, LEASED, {
      action: null,
      agent: null,
      branch: `ari/task/${LEASED}`,
      commit: null,
      fork: await repo.git("rev-parse", "HEAD"),
      pid: DEAD_PID,
      reason: null,
      run: "20261211T100000000Z",
      start: null,
      state: "waiting",
      step: null,
      task: LEASED,
      tip: null,
      unavailableRuns: 0,
      updated: "2026-12-11T10:00:00.000Z",
      version: 1,
      worktree,
    });
    return worktree;
  }

  function write(worktree: string, path: string, text: string): void {
    const target = join(worktree, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, text);
  }

  test("changes with the launch HEAD, the integration branch, the leases and every worktree's pointer", async () => {
    const seen = new Set([await signature()]);
    const changed = async (what: string): Promise<void> => {
      const next = await signature();
      expect([what, seen.has(next)]).toEqual([what, false]);
      seen.add(next);
    };

    await repo.commitAll("a new commit on the launch branch");
    await changed("launch HEAD");
    await repo.git("branch", "ari/integration");
    await changed("integration branch");
    await leasedWorktree();
    await changed("a new lease");
    writeFileSync(join(runDirectory(repo), "tasks", `${LEASED}.json`), stableStringify({ broken: true }));
    await changed("the bytes of a lease");
    mkdirSync(join(repo.root, ".git", "ari"), { recursive: true });
    writeFileSync(join(repo.root, ".git", "ari", "active.json"), '{"since":"x","task":"t"}');
    await changed("the main checkout's pointer");
    const linked = join(repo.root, ".git", "worktrees", LEASED, "ari");
    mkdirSync(linked, { recursive: true });
    writeFileSync(join(linked, "active.json"), `{"since":"x","task":"${LEASED}"}`);
    await changed("a linked worktree's pointer");
  });

  test("changes with each input of a leased worktree and marks what is missing", async () => {
    const worktree = await leasedWorktree();
    const home = process.env.HOME;
    process.env.HOME = join(repo.parent, "home");
    process.env.ARI_TRUST_CONFIG = "0";
    try {
      const seen = new Set([await signature()]);
      const changed = async (what: string, change: () => unknown): Promise<void> => {
        await change();
        const next = await signature();
        expect([what, seen.has(next)]).toEqual([what, false]);
        seen.add(next);
      };

      await changed("its HEAD", () => repo.gitIn(worktree, "commit", "--quiet", "--allow-empty", "-m", "work"));
      await repo.gitIn(worktree, "checkout", "--quiet", "--detach");
      await changed("its task branch", async () =>
        repo.git("update-ref", `refs/heads/ari/task/${LEASED}`, await repo.git("rev-parse", "main")),
      );
      await changed("its configuration", () =>
        write(
          worktree,
          ".ari/config.json",
          stableStringify({ agents: { stub: { command: ["sh", "-c", "true", "{prompt}"] } } }),
        ),
      );
      expect(await lines()).toContain(`worktree ${LEASED} trusted false`);
      await changed("its trust record", () => {
        writeTrustRecord(worktree, trustStatus(worktree, readConfig(worktree)).sha256);
      });
      expect(await lines()).toContain(`worktree ${LEASED} trusted true`);
      await changed("its packs", () => write(worktree, ".ari/packs/extra.yml", "name: extra\n"));
      await changed("its contract", () => write(worktree, `.ari/tasks/${LEASED}.md`, "---\ntitle: x\n---\n"));
      await changed("its record", () => write(worktree, `.ari/tasks/${LEASED}.json`, "{}\n"));
      expect(await lines()).toContain(`branch ${MISSING}`);

      await changed("a missing worktree", () => rmSync(worktree, { force: true, recursive: true }));
      expect(await lines()).toContain(`worktree ${LEASED} ${MISSING}`);
    } finally {
      if (home === undefined) delete process.env.HOME;
      else process.env.HOME = home;
    }
  });

  test("ignores new commits on a diverged launch branch, which a pass would not see", async () => {
    await repo.git("branch", "ari/integration");
    await repo.git("checkout", "--quiet", "ari/integration");
    await repo.commitAll("only on the integration branch");
    await repo.git("checkout", "--quiet", "main");
    await repo.commitAll("only on the launch branch");
    const before = await signature(true);
    const head = await signature(false);

    await repo.commitAll("another launch commit");

    expect(await signature(true)).toBe(before);
    expect(await signature(false)).not.toBe(head);
  });

  test("follows committed work only: an uncommitted edit of the launch checkout, which a pass refuses, changes nothing", async () => {
    const before = await signature();
    editConfig(repo, (config) => {
      config.run = { watchIntervalSeconds: 30 };
    });

    expect(await signature()).toBe(before);
    await repo.commitAll("watch every 30 seconds");
    expect(await signature()).not.toBe(before);
  });
});

import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { RETRIED_TAGS } from "../../src/services/run-watch/classify";
import { TRYING_AGAIN, watchLoop } from "../../src/services/run-watch/loop";
import { readPassResult } from "../../src/services/run-watch/pass";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { queueAgent, WRITE_OWN_FILE } from "../helpers/run-queue";
import { errorPass, fakeWatch, IDLE_PREFIX, reportCount, reportPass, STOPPED, startWatch } from "../helpers/run-watch";

const MS_PER_SECOND = 1000;
const INTERVAL_SECONDS = 5;
const USAGE_EXIT = 2;
const SIGTERM_EXIT = 143;
const WATCH_TIMEOUT_MS = 120_000;
const NO_REPORT = { kind: "none", exitCode: 137 } as const;
const CONTRACTED_TAGS = [
  "RunConfigUncommitted",
  "InvalidConfig",
  "RunBranchUnusable",
  "RunWorktreesLocation",
  "ConfigNotTrusted",
  "RunInProgress",
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function failedReport(reason = "the branch moved during the pass"): ReturnType<typeof reportPass> {
  return reportPass({ reason, state: "failed" });
}

describe("the refusals that the watch retries", () => {
  test("are exactly the clearable ones", () => {
    expect([...RETRIED_TAGS].sort()).toEqual([...CONTRACTED_TAGS].sort());
  });

  test.each(CONTRACTED_TAGS)("retries a pass refused with %s after one interval", async (tag) => {
    const fake = fakeWatch([errorPass(tag), reportPass()], { intervalSeconds: INTERVAL_SECONDS, waits: 1 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(2);
    expect(fake.waits[0]).toBe(INTERVAL_SECONDS * MS_PER_SECOND);
    expect(fake.lines).toContain(`watch pass 2 (${TRYING_AGAIN})`);
    expect(fake.lines.filter((line) => line.includes(tag))).toHaveLength(1);
  });

  test("prints one line each time the cause changes, not one per retry", async () => {
    const fake = fakeWatch(
      [
        errorPass("RunInProgress"),
        errorPass("RunInProgress"),
        errorPass("RunConfigUncommitted"),
        errorPass("RunConfigUncommitted"),
        errorPass("RunInProgress"),
      ],
      { waits: 4 },
    );

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    const causes = fake.lines.filter((line) => line.startsWith("the pass was refused"));
    expect(causes.map((line) => line.split(" ")[5])).toEqual([
      "RunInProgress:",
      "RunConfigUncommitted:",
      "RunInProgress:",
    ]);
    expect(fake.lines.filter((line) => line.startsWith("watch pass "))).toHaveLength(5);
  });

  test("keeps retrying a failed report with a growing delay", async () => {
    const fake = fakeWatch([failedReport(), NO_REPORT, failedReport("git failed"), reportPass()], { waits: 8 });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(4);
    expect(fake.lines.filter((line) => line.includes("; trying again in "))).toEqual([
      "the pass ended failed: the branch moved during the pass; trying again in 60s",
      "the pass exited with code 137 without a report; trying again in 120s",
      "the pass ended failed: git failed; trying again in 240s",
    ]);
    expect(fake.lines).toContain(`watch pass 4 (${TRYING_AGAIN})`);
  });

  test("starts the count again after a pass that ran", async () => {
    const fake = fakeWatch([failedReport(), failedReport(), reportPass(), failedReport()], {
      onWait: (count) => {
        if (count === 3) fake.setSignature("new work");
        if (count === 4) fake.setSignature("more work");
      },
      waits: 4,
    });

    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(fake.starts).toHaveLength(4);
    expect(
      fake.lines.filter((line) => line.includes("; trying again in ")).map((line) => line.split(" ").at(-1)),
    ).toEqual(["60s", "120s", "60s"]);
  });

  test("ends with exit 1 and the queue's reason when the queue stopped", async () => {
    const stopped = reportPass({ reason: "two tasks ended unavailable in this run", run: "20261211T100500000Z" });
    const fake = fakeWatch([reportPass(), stopped], { onWait: () => fake.setSignature("changed"), waits: 3 });

    const result = await watchLoop(fake.deps);

    expect(result.watch.reason).toBe("the queue stopped: two tasks ended unavailable in this run");
    expect(result.watch.passes).toEqual(["20261211T100000000Z", "20261211T100500000Z"]);
    expect(result.report?.run).toBe("20261211T100500000Z");
  });

  test.each([
    ["RunInTaskWorktree", 1],
    ["UsageError", USAGE_EXIT],
    ["Exit", 1],
  ])("ends on any other error document (%s) with that document's tag and exit code", async (tag, exitCode) => {
    const fake = fakeWatch([reportPass(), errorPass(tag, exitCode)], {
      onWait: () => fake.setSignature("changed"),
      waits: 3,
    });

    const refused = await watchLoop(fake.deps).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(Exit);
    expect(refused).toMatchObject({ _tag: tag, exitCode, hint: `Fix ${tag}`, message: `${tag} refused the pass` });
  });

  test("starts no pass while the configuration does not load, and says so once per message", async () => {
    const budgeted = fakeWatch([reportPass()], {
      onWait: (count) => {
        if (count === 2) budgeted.setProblem("Invalid config: the JSON ends early");
        if (count === 4) budgeted.setProblem(null);
      },
      waits: 5,
    });
    budgeted.setProblem("Invalid config: run.retries must be at most 10");

    await expect(watchLoop(budgeted.deps)).rejects.toBe(STOPPED);

    expect(budgeted.starts).toHaveLength(1);
    expect(budgeted.waits).toHaveLength(5);
    expect(budgeted.lines.filter((line) => line.startsWith("the configuration does not load"))).toEqual([
      "the configuration does not load: Invalid config: run.retries must be at most 10; checking again in 60s",
      "the configuration does not load: Invalid config: the JSON ends early; checking again in 60s",
    ]);
    expect(budgeted.lines).toContain("watch pass 1 (first pass)");
  });
});

describe("the output of a pass", () => {
  test("reads a report, an error document and anything else as no report", () => {
    const report = reportPass();
    if (report.kind !== "report") throw new Error("not a report");
    expect(readPassResult(JSON.stringify(report.report), 1)).toEqual(report);
    expect(
      readPassResult(
        JSON.stringify({ error: { _tag: "RunInProgress", causes: [], exitCode: 1, hint: null, message: "busy" } }),
        1,
      ),
    ).toEqual({ error: { exitCode: 1, hint: null, message: "busy", tag: "RunInProgress" }, kind: "error" });
    expect(readPassResult("", null)).toEqual({ exitCode: null, kind: "none" });
    expect(readPassResult('{"state":"finished"}', 1)).toEqual({ exitCode: 1, kind: "none" });
  });
});

describe("refusals at the command line", () => {
  test("refuses InsideRun once, before any pass", async () => {
    const result = await ari(repo, ["run", "--all", "--watch", "--json"], { env: { ARI_RUN: "20261211T100000000Z" } });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error._tag).toBe("InsideRun");
    expect(result.stderr).not.toContain("watch pass");
    expect(reportCount(repo)).toBe(0);
  });

  test("ends with the framework's error document when a pass refuses with RunInTaskWorktree", async () => {
    await repo.git("worktree", "add", "--quiet", "-b", "inside", ".ari-worktrees/inside");

    const result = await ari(repo, ["run", "--all", "--watch", "--json"], {
      cwd: `${repo.root}/.ari-worktrees/inside`,
    });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ error: { _tag: "RunInTaskWorktree", exitCode: 1 } });
    expect(result.stderr).toContain("ari run: watch pass 1 (first pass)");
  });

  test(
    "waits without a pass while a real configuration is half edited, then runs once it loads",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      await repo.commitAll("agent");
      const committed = repo.read(".ari/config.json");
      repo.write(".ari/config.json", committed.slice(0, committed.length / 2));
      const watch = startWatch(repo, ["--interval", String(INTERVAL_SECONDS), "--json"]);

      await watch.waitForStderr("ari run: the configuration does not load");
      expect(watch.stderr()).not.toContain("watch pass");
      expect(reportCount(repo)).toBe(0);
      repo.write(".ari/config.json", committed);
      await watch.waitForStderr(IDLE_PREFIX);

      expect(watch.stderr().split("the configuration does not load")).toHaveLength(2);
      expect(watch.stderr()).toContain("ari run: watch pass 1 (first pass)");
      expect(reportCount(repo)).toBe(1);
      watch.child.kill("SIGTERM");
      const ended = await watch.ended();
      expect(ended.exitCode).toBe(SIGTERM_EXIT);
      expect(ended.stdout).toBe("");
    },
    WATCH_TIMEOUT_MS,
  );
});

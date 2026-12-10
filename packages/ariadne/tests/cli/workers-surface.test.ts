import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, featureContract, featureTask, standInAgent } from "../helpers/run";
import { basicContract, type ErrorDocument, type QueueReport, readyTasks, runAll, taskOf } from "../helpers/run-queue";
import {
  finished,
  overlapped,
  PAUSE_SECONDS,
  sawEachOther,
  startWorkers,
  workersAgent,
  workersDirectory,
} from "../helpers/workers";

type Option = { flag: string; type: string };
type Help = { options: Option[]; examples: string[] };
type Trust = { sha256: string; state: string };

const PACKAGE = join(import.meta.dir, "..", "..");
const REPOSITORY = join(PACKAGE, "..", "..");
const RUN_TIMEOUT_MS = 120_000;
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const USAGE_EXIT = 2;
const RANGE_MESSAGE = "--workers takes a whole number from 1 to 8";
const RANGE_HINT = "Pass --workers <1-8>, or leave it out to use run.workers (default 1)";
const OUT_OF_RANGE = ["0", "9", "1.5"];
const WITHOUT_ALL: [string, string[]][] = [
  ["alone", ["--workers", "2"]],
  ["with --task", ["--task", "a", "--workers", "2"]],
  ["with --report", ["--report", "--workers", "2"]],
];
const INVALID_SETTINGS: unknown[] = [0, 9, 1.5, "2"];
const NAMED: [string, string[]][] = [
  ["packages/ariadne/README.md", ["--workers", "run.workers", "ari/run/workers/"]],
  [
    "packages/ariadne/docs/reference.md",
    [
      "--workers",
      "run.workers",
      "static prefix",
      "ari/run/workers/<run>/<id>.log",
      "ari/run/workers/<run>/<id>.json",
      '"workers":',
      '"worker":',
      "adopted",
      "RunInProgress",
      "RunInTaskWorktree",
      "ari run --task",
    ],
  ],
  ["packages/ariadne/docs/design.md", ["ari/run/workers/", "adopted"]],
  ["SECURITY.md", ["ari/run/workers/"]],
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function usageError(args: string[]): Promise<ErrorDocument["error"]> {
  const result = await ari(repo, ["run", ...args, "--json"]);
  expect(result.exitCode).toBe(USAGE_EXIT);
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

async function trust(args: string[] = []): Promise<Trust> {
  const shown = await ari(repo, ["approve", "--config", ...args, "--json"], { env: UNTRUSTED });
  return JSON.parse(shown.stdout) as Trust;
}

describe("the --workers option", () => {
  test.each(OUT_OF_RANGE)("refuses --workers %s with a hint that names the range", async (value) => {
    const error = await usageError(["--all", "--workers", value]);

    expect(error.message).toBe(RANGE_MESSAGE);
    expect(error.hint).toBe(RANGE_HINT);
  });

  test("refuses a value that is not a number with the parser's message", async () => {
    const error = await usageError(["--all", "--workers", "x"]);

    expect(error.message).toBe('Invalid number for --workers: "x"');
  });

  test.each(WITHOUT_ALL)("refuses --workers %s", async (_name, args) => {
    const error = await usageError(args);

    expect(error.hint ?? "").not.toBe("");
  });

  test("is declared as a number with an example", async () => {
    const help = await ariJson<Help>(repo, ["run", "--help"]);

    expect(help.options.find((option) => option.flag === "--workers")?.type).toBe("number");
    expect(help.examples.some((example) => example.includes("--workers"))).toBe(true);
  });
});

describe("the run.workers setting", () => {
  test.each(INVALID_SETTINGS)("refuses run.workers %p", async (workers) => {
    editConfig(repo, (config) => {
      config.run = { workers };
    });

    const result = await ari(repo, ["run", "--all", "--json"]);

    expect(result.exitCode).toBe(1);
    expect((JSON.parse(result.stdout) as ErrorDocument).error.message).toContain("run.workers");
  });

  test(
    "runs two tasks at once when it is 2 and no flag is given",
    async () => {
      workersAgent(
        repo,
        ["started", 'case "$id" in a) await_start b ;; b) await_start a ;; esac', "write_own", "ended"].join("\n"),
      );
      editConfig(repo, (config) => {
        config.run = { workers: 2 };
      });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);

      const result = await runAll(repo);

      expect(result.exitCode).toBe(0);
      expect(result.report.workers).toBe(2);
      expect(taskOf(result.report, "a").outcome).toBe("integrated");
      expect(taskOf(result.report, "b").outcome).toBe("integrated");
      expect(sawEachOther(repo, "a", "b")).toBe(true);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "is overridden by --workers 1, which runs one task at a time without worker files",
    async () => {
      workersAgent(repo, ["started", `sleep ${PAUSE_SECONDS}`, "write_own", "ended"].join("\n"));
      editConfig(repo, (config) => {
        config.run = { workers: 2 };
      });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);

      const result = await finished(startWorkers(repo, ["--workers", "1", "--json"]));

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(taskOf(report, "a").outcome).toBe("integrated");
      expect(taskOf(report, "b").outcome).toBe("integrated");
      expect(overlapped(repo, "a", "b")).toBe(false);
      expect(existsSync(workersDirectory(repo))).toBe(false);
    },
    RUN_TIMEOUT_MS,
  );

  test("changes neither the frozen gates of a started task nor the trust digest", async () => {
    standInAgent(repo, "true");
    await repo.commitAll("agent");
    expect((await trust(["--yes"])).state).toBe("trusted");
    const id = await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    const before = await trust();
    expect(before.state).toBe("trusted");

    editConfig(repo, (config) => {
      config.run = { workers: 3 };
    });
    repo.write("src/feature.txt", "done\n");

    expect(await trust()).toEqual(before);
    expect(await ariJson<{ outcome: string }>(repo, ["done"])).toMatchObject({ outcome: "done", task: id });
  });
});

describe("the documentation of run workers", () => {
  test.each(NAMED)("%s names the workers' surface and files", (file, phrases) => {
    const text = readFileSync(join(REPOSITORY, file), "utf8");

    for (const phrase of phrases) expect([file, phrase, text.includes(phrase)]).toEqual([file, phrase, true]);
  });
});

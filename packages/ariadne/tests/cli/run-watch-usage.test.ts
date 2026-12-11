import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, featureContract, featureTask, standInAgent } from "../helpers/run";
import { type ErrorDocument, queueAgent, WRITE_OWN_FILE } from "../helpers/run-queue";
import { IDLE_PREFIX, reportCount, startWatch } from "../helpers/run-watch";

type Option = { flag: string; type: string };
type Help = { options: Option[]; examples: string[] };
type Trust = { sha256: string; state: string };

const PACKAGE = join(import.meta.dir, "..", "..");
const USAGE_EXIT = 2;
const SIGTERM_EXIT = 143;
const WATCH_TIMEOUT_MS = 120_000;
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const RANGE_MESSAGE = "--interval takes a whole number of seconds from 5 to 3600";
const RANGE_HINT = "Pass --interval <5-3600>, or leave it out to use run.watchIntervalSeconds (default 60)";
const MISUSES: [string, string[], string][] = [
  ["--watch without --all", ["--watch"], "--watch needs --all"],
  ["--watch with --task", ["--watch", "--task", "a"], "--watch needs --all"],
  ["--interval without --watch", ["--all", "--interval", "10"], "--interval needs --watch"],
  ["--interval alone", ["--interval", "10"], "--interval needs --watch"],
  ["--report with --watch", ["--report", "--watch"], "--report only reads the last run's report"],
  ["--report with --interval", ["--report", "--interval", "10"], "--report only reads the last run's report"],
];
const OUT_OF_RANGE = ["4", "3601", "7.5", "0"];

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

describe("the --watch and --interval options", () => {
  test.each(MISUSES)("refuse %s with exit 2", async (_name, args, message) => {
    const error = await usageError(args);

    expect(error.message).toBe(message);
    expect(error.hint ?? "").not.toBe("");
  });

  test.each(OUT_OF_RANGE)("refuse --interval %s with the range", async (value) => {
    const error = await usageError(["--all", "--watch", "--interval", value]);

    expect(error.message).toBe(RANGE_MESSAGE);
    expect(error.hint).toBe(RANGE_HINT);
  });

  test("are declared with an example", async () => {
    const help = await ariJson<Help>(repo, ["run", "--help"]);

    expect(help.options.find((option) => option.flag === "--watch")?.type).toBe("boolean");
    expect(help.options.find((option) => option.flag === "--interval")?.type).toBe("number");
    expect(help.examples.some((example) => example.includes("--watch"))).toBe(true);
  });
});

describe("the poll period", () => {
  test(
    "comes from --interval, and the watch prints a line when each pass starts and when it goes idle",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      await repo.commitAll("agent");
      const watch = startWatch(repo, ["--interval", "5", "--json"]);

      await watch.waitForStderr(IDLE_PREFIX);

      const lines = watch.stderr().split("\n");
      expect(lines.filter((line) => line.startsWith("ari run: watch pass 1 ("))).toEqual([
        "ari run: watch pass 1 (first pass)",
      ]);
      expect(lines.filter((line) => line.startsWith(IDLE_PREFIX))).toEqual(["ari run: watching; next check in 5s"]);
      expect(reportCount(repo)).toBe(1);
      watch.child.kill("SIGTERM");
      expect((await watch.ended()).exitCode).toBe(SIGTERM_EXIT);
    },
    WATCH_TIMEOUT_MS,
  );

  test(
    "comes from run.watchIntervalSeconds without the option",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      editConfig(repo, (config) => {
        config.run = { watchIntervalSeconds: 7 };
      });
      await repo.commitAll("agent");
      const watch = startWatch(repo, ["--json"]);

      await watch.waitForStderr(IDLE_PREFIX);

      expect(watch.stderr()).toContain("ari run: watching; next check in 7s");
      watch.child.kill("SIGTERM");
      expect((await watch.ended()).exitCode).toBe(SIGTERM_EXIT);
    },
    WATCH_TIMEOUT_MS,
  );

  test("run.watchIntervalSeconds changes neither the frozen gates of a started task nor the trust digest", async () => {
    standInAgent(repo, "true");
    await repo.commitAll("agent");
    expect((await trust(["--yes"])).state).toBe("trusted");
    const id = await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    const before = await trust();

    editConfig(repo, (config) => {
      config.run = { watchIntervalSeconds: 120 };
    });
    repo.write("src/feature.txt", "done\n");

    expect(await trust()).toEqual(before);
    expect(await ariJson<{ outcome: string }>(repo, ["done"])).toMatchObject({ outcome: "done", task: id });
  });

  test("an invalid run.watchIntervalSeconds is a configuration error with its path", async () => {
    editConfig(repo, (config) => {
      config.run = { watchIntervalSeconds: 2 };
    });

    const doctor = await ari(repo, ["doctor", "--json"]);

    const checks = (JSON.parse(doctor.stdout) as { checks: { name: string; status: string; detail: string }[] }).checks;
    const configuration = checks.find((check) => check.name === "configuration");
    expect(configuration?.status).toBe("fail");
    expect(configuration?.detail).toContain("run.watchIntervalSeconds");
  });
});

describe("the documentation of the watch", () => {
  test.each([
    ["README.md", ["--watch", "--interval", "run.watchIntervalSeconds"]],
    [
      "docs/reference.md",
      [
        "--watch",
        "--interval",
        "run.watchIntervalSeconds",
        "not a daemon",
        "ordinary run",
        "newest 20",
        "unrelated passes",
      ],
    ],
    ["docs/design.md", ["--watch", "not a daemon", "ordinary run"]],
  ])("%s names the watch", (file, phrases) => {
    const text = readFileSync(join(PACKAGE, file), "utf8");

    for (const phrase of phrases) expect([file, phrase, text.includes(phrase)]).toEqual([file, phrase, true]);
  });
});

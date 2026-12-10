import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig } from "../helpers/run";
import { fixtureLease } from "../helpers/run-ledger";
import { runDirectory, worktreeOf, writeLockFile } from "../helpers/run-queue";

type Check = { name: string; status: "ok" | "warn" | "fail"; detail: string; hint: string | null };
type Report = { ok: boolean; checks: Check[]; skipped: { name: string; reason: string }[] };

const RUN_CHECKS = ["run lock", "run leases", "run worktrees", "run agent groups", "run branch", "run setup"];
const POLL_MS = 50;
const POLLS = 200;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const sleepers: number[] = [];

afterEach(() => {
  for (const pid of sleepers.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {}
  }
});

async function doctor(): Promise<Report> {
  const result = await ari(repo, ["doctor", "--json"]);
  return JSON.parse(result.stdout) as Report;
}

function runChecks(report: Report): Check[] {
  return report.checks.filter((check) => check.name.startsWith("run "));
}

function check(report: Report, name: string): Check | undefined {
  return report.checks.find((entry) => entry.name === name);
}

function okWithoutRunChecks(report: Report): boolean {
  return report.checks.filter((entry) => !entry.name.startsWith("run ")).every((entry) => entry.status !== "fail");
}

function digest(directory: string): Record<string, string> {
  if (!existsSync(directory)) return {};
  return Object.fromEntries(
    readdirSync(directory, { recursive: true })
      .map((entry) => join(directory, String(entry)))
      .map((path) => {
        const stat = statSync(path);
        const content = stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "dir";
        return [relative(directory, path), `${content}:${stat.mtimeMs}`];
      }),
  );
}

async function orphanGroup(): Promise<number> {
  const pidFile = join(repo.parent, "orphan.pid");
  const leader = Bun.spawn(["sh", "-c", `sleep 60 & echo $! > '${pidFile}'; exit 0`], {
    detached: true,
    stderr: "ignore",
    stdin: "ignore",
    stdout: "ignore",
  });
  sleepers.push(leader.pid);
  await leader.exited;
  for (let poll = 0; poll < POLLS && !existsSync(pidFile); poll++) await Bun.sleep(POLL_MS);
  return leader.pid;
}

describe("the run checks of ari doctor", () => {
  test("are all ok in a clone whose run state is clean", async () => {
    mkdirSync(runDirectory(repo), { recursive: true });

    const report = await doctor();

    expect(runChecks(report).map((entry) => [entry.name, entry.status])).toEqual(
      RUN_CHECKS.map((name) => [name, "ok"]),
    );
  });

  test.each([
    [
      "run lock",
      async () => {
        writeLockFile(repo, { pid: 999_999 });
      },
    ],
    [
      "run leases",
      async () => {
        fixtureLease(repo, "gone");
      },
    ],
    [
      "run worktrees",
      async () => {
        mkdirSync(runDirectory(repo), { recursive: true });
        mkdirSync(worktreeOf(repo, "stray"), { recursive: true });
      },
    ],
    [
      "run agent groups",
      async () => {
        const pgid = await orphanGroup();
        mkdirSync(worktreeOf(repo, "a"), { recursive: true });
        fixtureLease(repo, "a", {
          agent: { exited: false, pgid, pid: pgid, since: "2026-12-09T00:00:00.000Z", start: "gone" },
        });
      },
    ],
    [
      "run branch",
      async () => {
        mkdirSync(runDirectory(repo), { recursive: true });
        await repo.git("worktree", "add", "--quiet", "-b", "ari/integration", join(repo.parent, "elsewhere"));
      },
    ],
    [
      "run setup",
      async () => {
        mkdirSync(runDirectory(repo), { recursive: true });
        repo.write(".gitignore", "node_modules/\n");
        await repo.commitAll("ignore");
        repo.write("node_modules/pkg/index.js", "");
      },
    ],
  ])("warns with a hint for %s and changes nothing", async (name, create) => {
    await create();
    const before = digest(runDirectory(repo));

    const report = await doctor();

    const found = check(report, name);
    expect(found?.status).toBe("warn");
    expect(found?.hint).not.toBeNull();
    expect(found?.hint?.length).toBeGreaterThan(0);
    expect(runChecks(report).every((entry) => entry.status !== "fail")).toBe(true);
    expect(report.ok).toBe(okWithoutRunChecks(report));
    expect(digest(runDirectory(repo))).toEqual(before);
    for (const pid of sleepers) {
      const member = Number(readFileSync(join(repo.parent, "orphan.pid"), "utf8").trim());
      expect(alive(pid)).toBe(false);
      expect(alive(member)).toBe(true);
    }
  });

  test.each([
    [
      "an ignored node_modules",
      "node_modules",
      async () => {
        repo.write(".gitignore", "node_modules/\n");
        await repo.commitAll("ignore");
        repo.write("node_modules/pkg/index.js", "");
      },
    ],
    [
      "a .venv that git neither tracks nor ignores",
      ".venv",
      async () => {
        repo.write(".venv/bin/python", "");
      },
    ],
  ])("warns about %s, and not once run.setup is set", async (_name, directory, create) => {
    mkdirSync(runDirectory(repo), { recursive: true });
    await create();

    const missing = check(await doctor(), "run setup");
    editConfig(repo, (config) => {
      config.run = { setup: [["true"]] };
    });
    const set = check(await doctor(), "run setup");

    expect(missing?.status).toBe("warn");
    expect(missing?.hint).toContain(directory);
    expect(set?.status).toBe("ok");
  });

  test("do not appear without run state or without a readable configuration", async () => {
    const without = await doctor();
    repo.write(".ari/config.json", "{ not json");
    const unreadable = await doctor();
    mkdirSync(runDirectory(repo), { recursive: true });
    writeFileSync(join(runDirectory(repo), "lock.json"), "{}");
    const unreadableWithRun = await doctor();

    expect(runChecks(without)).toEqual([]);
    expect(runChecks(unreadableWithRun)).toEqual([]);
    expect(unreadableWithRun.skipped).toEqual(unreadable.skipped);
    expect(unreadable.skipped.length).toBeGreaterThan(0);
  });
});

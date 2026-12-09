import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  gitShim,
  leaseFiles,
  queueAgent,
  readyTasks,
  runAll,
  runAllRefused,
  runDirectory,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

type TrustDocument = { sha256: string; commands: { source: string; command: string }[] };

const PRIVATE_MODE = 0o600;
const MODE_OF = 'stat -f %Lp "$f" 2>/dev/null || stat -c %a "$f"';
const MODE_BITS = 0o777;
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const GITIGNORE = ["/config/*.local", "/.env", "/.env.*", "/.setup-marker", "/.claude/", "/secret.txt", ""].join("\n");

const repo = perTestRepo(() =>
  seededRepo({ ".gitignore": GITIGNORE, "README.md": "# fixture\n", "docs/guide.md": "# Guide\n" }),
);

function setRunKeys(run: Record<string, unknown>): void {
  editConfig(repo, (config) => {
    config.run = { ...((config.run as Record<string, unknown> | undefined) ?? {}), ...run };
  });
}

function excludeLines(): string[] {
  const path = join(repo.root, ".git", "info", "exclude");
  return existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => line === "/.ari-worktrees/")
    : [];
}

function trustFiles(): string[] {
  const directory = join(repo.parent, "home", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory) : [];
}

describe("the worktree location", () => {
  test("puts worktrees under .ari-worktrees and adds one exclude line across two runs", async () => {
    queueAgent(repo, `${WRITE_OWN_FILE}; pwd > "$id/where.txt"`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);

    const first = await runAll(repo);
    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await readyTasks(repo, [basicContract("b")]);
    const second = await runAll(repo);

    expect(first.exitCode).toBe(0);
    expect(second.exitCode).toBe(0);
    expect(await repo.git("show", "ari/integration:a/where.txt")).toBe(worktreeOf(repo, "a"));
    expect(await repo.git("show", "ari/integration:b/where.txt")).toBe(worktreeOf(repo, "b"));
    expect(excludeLines()).toHaveLength(1);
    expect(await repo.git("status", "--porcelain")).toBe("");
  });

  test.each<[string, (root: string, parent: string) => string]>([
    ["a tracked directory", () => "docs"],
    ["a path inside .git", () => ".git/worktrees-of-ari"],
    ["a path inside .ari", () => ".ari/worktrees"],
    ["a path inside a linked worktree", (_root, parent) => join(parent, "linked", "worktrees")],
    ["an absolute path under the temporary directory", (_root, parent) => join(parent, "elsewhere")],
    ["a relative path that git does not ignore", () => "unignored"],
  ])("refuses %s before any worktree add", async (_name, location) => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.git("worktree", "add", "--quiet", "-b", "linked", join(repo.parent, "linked"));
    setRunKeys({ worktrees: location(repo.root, repo.parent) });
    await repo.commitAll("location");
    await readyTasks(repo, [basicContract("a")]);
    const shim = gitShim(repo);

    const refused = await runAllRefused(repo, shimmedEnv(repo, shim));

    expect(refused.exitCode).toBe(1);
    expect(refused.error._tag).toBe("RunWorktreesLocation");
    expect(shim.calls().some((call) => call.args.includes("worktree add"))).toBe(false);
  });

  test("refuses an uncommitted configuration before anything changes", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    setRunKeys({ retries: 1 });

    const refused = await runAllRefused(repo);

    expect(refused.error._tag).toBe("RunConfigUncommitted");
    expect(existsSync(runDirectory(repo))).toBe(false);
    expect(await repo.git("branch", "--list", "ari/*")).toBe("");
  });
});

describe("files carried into a task worktree", () => {
  test("copies ignored files byte for byte with their mode, never a tracked one, and .env only when named", async () => {
    const report = join(repo.parent, "seen.txt");
    queueAgent(
      repo,
      `${WRITE_OWN_FILE}; for f in config/app.local .env .env.test .claude/settings.json; do if [ -e "$f" ]; then echo "$f $(${MODE_OF})" >> '${report}'; fi; done; cat docs/guide.md >> '${report}'`,
    );
    setRunKeys({ copy: ["config/*.local", ".env.*", "docs/*.md"] });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    repo.write("config/app.local", "local settings\n");
    chmodSync(join(repo.root, "config/app.local"), PRIVATE_MODE);
    repo.write(".env", "TOKEN=placeholder\n");
    repo.write(".env.test", "TOKEN=placeholder\n");
    repo.write("docs/guide.md", "# Guide, edited here\n");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(readFileSync(report, "utf8").split("\n")).toEqual(["config/app.local 600", "# Guide", ""]);
  });

  test("copies .env when an entry names it and the hook settings only when they hold ari's hooks", async () => {
    const report = join(repo.parent, "seen.txt");
    queueAgent(
      repo,
      `${WRITE_OWN_FILE}; for f in .env .claude/settings.json; do if [ -e "$f" ]; then echo "$f $(${MODE_OF})" >> '${report}'; fi; done`,
    );
    setRunKeys({ copy: [".env"] });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);
    repo.write(".env", "TOKEN=placeholder\n");
    repo.write(".claude/settings.json", "{}\n");

    await runAll(repo);
    const plain = readFileSync(report, "utf8");
    expect(plain).toContain(".env ");
    expect(plain).not.toContain(".claude/settings.json");

    const installed = await ari(repo, ["install", "--agent", "claude", "--hooks", "--yes"]);
    expect(installed.exitCode).toBe(0);
    const mode = statSync(join(repo.root, ".claude/settings.json")).mode & MODE_BITS;
    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await readyTasks(repo, [basicContract("c")]);
    await runAll(repo);

    expect(readFileSync(report, "utf8")).toContain(`.claude/settings.json ${mode.toString(8)}`);
  });

  test("skips a task whose carried file the branch does not ignore", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    setRunKeys({ copy: ["notes.txt"] });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    repo.write(".gitignore", `${GITIGNORE}/notes.txt\n`);
    repo.write("notes.txt", "private notes\n");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "a");
    expect(task.outcome).toBe("skipped");
    expect(task.reason).toContain("notes.txt");
  });
});

describe("run.setup", () => {
  test("runs before the first turn, skips only the task whose setup fails or leaves files", async () => {
    const seen = join(repo.parent, "setup-seen.txt");
    queueAgent(repo, `if [ -e .setup-marker ]; then echo "$id" >> '${seen}'; fi; ${WRITE_OWN_FILE}`);
    setRunKeys({
      setup: [
        ["touch", ".setup-marker"],
        ["sh", "-c", 'test "$(basename "$PWD")" != b'],
        ["sh", "-c", 'if [ "$(basename "$PWD")" = c ]; then touch stray.txt; fi'],
      ],
    });
    await repo.commitAll("agent and setup");
    await readyTasks(repo, [basicContract("a"), basicContract("b"), basicContract("c")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    expect(taskOf(result.report, "a").outcome).toBe("integrated");
    expect(taskOf(result.report, "b").outcome).toBe("skipped");
    expect(taskOf(result.report, "b").reason).toContain("run.setup[1]");
    expect(taskOf(result.report, "c").outcome).toBe("skipped");
    expect(taskOf(result.report, "c").reason).toContain("stray.txt");
    expect(readFileSync(seen, "utf8").trim()).toBe("a");
  });

  test("skips every task whose setup program cannot start, finishes the report and leaves no lock", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    setRunKeys({ setup: [["ari-no-such-setup-program"]] });
    await repo.commitAll("agent and setup");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    expect(result.report.state).toBe("finished");
    for (const id of ["a", "b"]) {
      expect(taskOf(result.report, id).outcome).toBe("skipped");
      expect(taskOf(result.report, id).reason).toContain("run.setup[0] (ari-no-such-setup-program) could not start");
    }
    expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
    expect(leaseFiles(repo)).toEqual([]);
  });
});

describe("trust in task worktrees", () => {
  test("carries a person's trust into the worktree, removes it afterwards, and waits when the branch differs", async () => {
    const checks = join(repo.parent, "check-ran");
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a", { checks: { exists: { run: `ls a/file.txt && touch '${checks}'` } } })]);
    const approved = await ari(repo, ["approve", "--config", "--yes"], { env: UNTRUSTED });
    expect(approved.exitCode).toBe(0);
    const before = trustFiles();

    const result = await runAll(repo, { env: UNTRUSTED });

    expect(result.exitCode).toBe(0);
    expect(existsSync(checks)).toBe(true);
    expect(trustFiles()).toEqual(before);

    await repo.git("switch", "--quiet", "-c", "other", "ari/integration");
    queueAgent(repo, `${WRITE_OWN_FILE}; true`);
    await readyTasks(repo, [basicContract("b")]);
    const ahead = await repo.git("rev-parse", "HEAD");
    await repo.git("switch", "--quiet", "main");
    await repo.git("update-ref", "refs/heads/ari/integration", ahead);
    rmSync(join(runDirectory(repo), "branch.json"));

    const waiting = await runAll(repo, { env: UNTRUSTED });

    expect(taskOf(waiting.report, "b")).toMatchObject({
      action: { command: "ari approve --config", cwd: worktreeOf(repo, "b") },
      outcome: "waiting",
    });
  });

  test("leaves the digest alone for run keys without setup, and lists run.setup when it is set", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    const plain = await ariJson<TrustDocument>(repo, ["approve", "--config"]);

    setRunKeys({ branch: "work/queue", copy: ["config/*.local"], worktrees: ".ari-worktrees" });
    const keyed = await ariJson<TrustDocument>(repo, ["approve", "--config"]);
    setRunKeys({ setup: [["bun", "install", "--frozen-lockfile"]] });
    const withSetup = await ariJson<TrustDocument>(repo, ["approve", "--config"]);

    expect(keyed.sha256).toBe(plain.sha256);
    expect(withSetup.sha256).not.toBe(plain.sha256);
    expect(withSetup.commands).toContainEqual(
      expect.objectContaining({ command: "bun install --frozen-lockfile", source: "run.setup[0]" }),
    );
  });
});

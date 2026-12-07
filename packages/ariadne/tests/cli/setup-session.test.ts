import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installClaudeShim, setupEnvironment } from "../helpers/claude-shim";
import { perTestRepo } from "../helpers/git-repo";
import { runSetup, setupRepo } from "../helpers/setup-session";
import { spawnInTerminal } from "../helpers/terminal";

const WAIT_LIMIT_MS = 20_000;
const POLL_MS = 20;
const SIGNAL_GRACE_MS = 400;
const HELD_END_LIMIT_MS = 5000;
const HOLD = [
  `trap ': > "$record/term"; exit 3' TERM HUP`,
  `trap ': > "$record/int"' INT`,
  ': > "$record/ready"',
  'while [ -d "$record" ] && [ ! -f "$record/release" ]; do sleep 0.05; done',
  "exit 5",
].join("\n");

const repo = perTestRepo(setupRepo);

async function waitFor(path: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (!existsSync(path)) {
    if (Date.now() > deadline) throw new Error(`${path} did not appear`);
    await Bun.sleep(POLL_MS);
  }
}

async function heldSession(
  signal: "SIGINT" | "SIGTERM" | "SIGHUP",
): Promise<{ exitCode: number; stdout: string; record: string }> {
  const shim = installClaudeShim(repo, { script: HOLD });
  const session = spawnInTerminal(repo, ["setup"], setupEnvironment(repo, [shim.directory]));
  const release = join(shim.record, "release");
  try {
    await waitFor(join(shim.record, "ready"));
    session.child.kill(signal);
    if (signal === "SIGINT") await Bun.sleep(SIGNAL_GRACE_MS);
    else await waitFor(join(shim.record, "term"));
    writeFileSync(release, "");
    const result = await session.finished;
    return { exitCode: result.exitCode, record: shim.record, stdout: result.stdout };
  } finally {
    writeFileSync(release, "");
    session.child.kill("SIGKILL");
  }
}

describe("the held session of these tests", () => {
  test("ends when its record directory is removed, so a failed test leaves no process behind", async () => {
    const record = join(repo.parent, "held-record");
    mkdirSync(record);
    const held = Bun.spawn(["sh", "-c", HOLD], { env: { ...process.env, record }, stderr: "ignore", stdout: "ignore" });
    try {
      await waitFor(join(record, "ready"));
      rmSync(record, { force: true, recursive: true });

      const outcome = await Promise.race([held.exited, Bun.sleep(HELD_END_LIMIT_MS).then(() => "still running")]);

      expect(outcome).toBe(5);
    } finally {
      held.kill("SIGKILL");
    }
  });
});

describe("ari setup returns what Claude Code returns", () => {
  test("its own exit code", async () => {
    const shim = installClaudeShim(repo, { script: "exit 7" });

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(7);
    expect(result.stdout).toContain("Claude Code exited with code 7");
  });

  test("128 and the signal number when a signal ended it, which Bun reports as no exit code", async () => {
    const killed = installClaudeShim(repo, { script: "kill -9 $$" });
    const terminated = installClaudeShim(repo, {
      directory: join(repo.parent, "second-bin"),
      record: join(repo.parent, "second-record"),
      script: "kill -TERM $$",
    });

    const first = await runSetup(repo, killed);
    const second = await runSetup(repo, terminated);

    expect(first.exitCode).toBe(137);
    expect(second.exitCode).toBe(143);
    expect(first.stdout).toContain("Claude Code exited with code 137");
  });

  test("after SIGINT, which only ari receives: it neither dies nor stops waiting, and it still reports", async () => {
    const result = await heldSession("SIGINT");

    expect(result.exitCode).toBe(5);
    expect(result.stdout).toContain("Claude Code exited with code 5");
    expect(existsSync(join(result.record, "int"))).toBe(false);
  });

  test("with its terminal streams inherited, so the person talks to Claude Code and not to ari", async () => {
    const shim = installClaudeShim(repo, {
      script: [
        "echo from-session-out",
        "echo from-session-err >&2",
        "read line",
        `printf '%s' "$line" > "$record/line"`,
      ].join("\n"),
    });
    const session = spawnInTerminal(repo, ["setup"], setupEnvironment(repo, [shim.directory]));
    session.child.stdin.write("typed by the person\n");
    await session.child.stdin.end();

    const result = await session.finished;

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("from-session-out");
    expect(result.stdout.indexOf("from-session-out")).toBeLessThan(result.stdout.indexOf("Claude Code exited"));
    expect(result.stderr).toContain("from-session-err");
    expect(readFileSync(join(shim.record, "line"), "utf8")).toBe("typed by the person");
  });

  test.each(["SIGTERM", "SIGHUP"] as const)(
    "after %s, which it forwards, with the code that Claude Code gave",
    async (signal) => {
      const result = await heldSession(signal);

      expect(existsSync(join(result.record, "term"))).toBe(true);
      expect(result.exitCode).toBe(3);
      expect(result.stdout).toContain("Claude Code exited with code 3");
    },
  );
});

describe("ari setup warns, and still starts", () => {
  test("when ari's Claude Code hooks are not installed", async () => {
    const shim = installClaudeShim(repo);
    rmSync(join(repo.root, ".claude", "settings.json"));

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    expect(result.stderr).toContain("warning: ari's hooks are not installed for Claude Code");
    expect(result.stderr).toContain("ari hooks install --agent claude");
  });

  test("when .claude/settings.json is not valid JSON, instead of crashing", async () => {
    const shim = installClaudeShim(repo);
    repo.write(".claude/settings.json", "{ not json");

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    expect(result.stderr).toContain(".claude/settings.json cannot be read as JSON");
  });

  test("when a CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md hides AGENTS.md from Claude Code", async () => {
    const shim = installClaudeShim(repo);
    repo.write("CLAUDE.md", "# Rules\n");
    repo.write(".claude/CLAUDE.md", "# Rules\n");
    repo.write("CLAUDE.local.md", "# Mine\n");

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    for (const file of ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"]) {
      expect(result.stderr).toContain(`warning: ${file} does not import AGENTS.md`);
    }
  });

  test("not when those files import AGENTS.md, directly, one file further on, or by being a link to it", async () => {
    const shim = installClaudeShim(repo);
    repo.write("CLAUDE.md", "See @docs/rules.md\n");
    repo.write("docs/rules.md", "Rules, and @../AGENTS.md\n");
    repo.write(".claude/CLAUDE.md", "@../AGENTS.md\n");
    symlinkSync(join(repo.root, "AGENTS.md"), join(repo.root, "CLAUDE.local.md"));

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).not.toContain("does not import AGENTS.md");
  });
});

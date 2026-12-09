import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLI_ENTRY, cliEnv } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";

const EXECUTABLE_MODE = 0o755;
const DECISION_LIMIT_MILLISECONDS = 20_000;
const EXIT_GRACE_MILLISECONDS = 15_000;
const TEST_TIMEOUT_MILLISECONDS = 90_000;
const ASK_REASON = "ari could not check this in time; write a simpler command, or ask a person to run it";

const repo = perTestRepo(() => seededRepo({ "src/app.ts": "a\n" }));

function stalledGit(): { directory: string; pids: string } {
  const directory = join(repo.parent, "stalled-git");
  const pids = join(repo.parent, "git-pids");
  mkdirSync(directory);
  writeFileSync(join(directory, "git"), `#!/bin/sh\necho $$ >> '${pids}'\nexec sleep 600\n`);
  chmodSync(join(directory, "git"), EXECUTABLE_MODE);
  return { directory, pids };
}

test(
  "a permission decision past its limit still answers ask, exits by itself with 0 and leaves no git process",
  async () => {
    const { directory, pids } = stalledGit();
    const env = cliEnv(repo);
    const child = Bun.spawn([process.execPath, CLI_ENTRY, "hook", "claude", "before-shell"], {
      cwd: repo.root,
      env: { ...env, PATH: `${directory}:${env.PATH ?? ""}` },
      stderr: "pipe",
      stdin: new TextEncoder().encode(
        JSON.stringify({ cwd: repo.root, tool_input: { command: "ls src" }, tool_name: "Bash" }),
      ),
      stdout: "pipe",
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), DECISION_LIMIT_MILLISECONDS + EXIT_GRACE_MILLISECONDS);
    const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    clearTimeout(timer);

    expect(child.signalCode).toBeNull();
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: ASK_REASON,
      },
    });
    expect(existsSync(pids)).toBe(true);
    const started = readFileSync(pids, "utf8").trim().split("\n").map(Number);
    expect(started.length).toBeGreaterThan(0);
    for (const pid of started) expect(alive(pid), `git ${pid}`).toBe(false);
  },
  TEST_TIMEOUT_MILLISECONDS,
);

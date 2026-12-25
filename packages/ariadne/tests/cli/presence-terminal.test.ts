import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { createRepo, perTestRepo, type TestRepo } from "../helpers/git-repo";
import { PROBE_ENTRY, PROBE_KEPT, PROBE_SCREEN, TEST_PRESENCE_VARIABLE, type TestPresence } from "../helpers/presence";
import { ENTER } from "../helpers/pty";
import { skKey } from "../helpers/sk-signature";
import { skSignerFixture } from "../helpers/sk-signer";

type ProbeRun = { exitCode: number; transcript: string };

const COLUMNS = 100;
const ROWS = 24;
const WAIT_MS = 10_000;
const POLL_MS = 10;
const PRINTED = /\{"(?:method|error)":"[A-Za-z-]+"\}/;
const CONFIRMED = { exitCode: 0, printed: '{"method":"terminal"}' };
const REFUSED = { exitCode: 1, printed: '{"error":"Cancel"}' };

const repo = perTestRepo(() => createRepo());

function probeEnv(target: TestRepo, presence: TestPresence): Record<string, string> {
  return { ...target.env, HOME: join(target.parent, "home"), [TEST_PRESENCE_VARIABLE]: presence };
}

async function waitFor(read: () => string, text: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!read().includes(text)) {
    if (Date.now() > deadline) throw new Error(`Missing '${text}': ${read()}`);
    await Bun.sleep(POLL_MS);
  }
}

async function probeInTerminal(target: TestRepo, answer: string): Promise<ProbeRun> {
  let transcript = "";
  const terminal = new Bun.Terminal({
    cols: COLUMNS,
    data(_terminal, data) {
      transcript += new TextDecoder().decode(data);
    },
    rows: ROWS,
  });
  const child = Bun.spawn([process.execPath, PROBE_ENTRY], {
    cwd: target.root,
    env: { ...probeEnv(target, "unavailable"), TERM: "xterm-256color" },
    terminal,
  });
  try {
    await waitFor(() => Bun.stripANSI(transcript), PROBE_SCREEN);
    terminal.write(answer);
    const timeout = setTimeout(() => child.kill(), WAIT_MS);
    try {
      return { exitCode: await child.exited, transcript: Bun.stripANSI(transcript) };
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    child.kill();
    terminal.close();
  }
}

function outcome(run: ProbeRun): { exitCode: number; printed: string | null } {
  return { exitCode: run.exitCode, printed: PRINTED.exec(run.transcript)?.[0] ?? null };
}

describe("the terminal key", () => {
  test("records on one y without Enter, after the screen that it was given", async () => {
    const run = await probeInTerminal(repo, "y");
    expect(run.transcript).toContain(`${PROBE_SCREEN}y`);
    expect(outcome(run)).toEqual(CONFIRMED);
  });

  test.each([
    ["n", "n"],
    ["Enter", ENTER],
    ["a paste that starts with y", `y${ENTER}ari next${ENTER}`],
  ])("ends as a cancel that says what was kept for %s", async (_name, answer) => {
    const run = await probeInTerminal(repo, answer);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain(`Not confirmed, so ${PROBE_KEPT}`);
  });
});

describe("the probe without a terminal", () => {
  test("refuses the terminal method when the streams are piped", async () => {
    const result = await runProcess([process.execPath, PROBE_ENTRY], {
      cwd: repo.root,
      env: probeEnv(repo, "unavailable"),
      stdin: "y\n",
    });
    expect(result.stdout).toContain('{"error":"ApproveNeedsTerminal"}');
    expect(result.exitCode).toBe(1);
  });

  test("uses Touch ID without a terminal and reports a cancelled dialog", async () => {
    const accepted = await runProcess([process.execPath, PROBE_ENTRY], {
      cwd: repo.root,
      env: probeEnv(repo, "accept"),
    });
    expect(accepted.stdout).toContain('{"method":"touch-id"}');
    const cancelled = await runProcess([process.execPath, PROBE_ENTRY], {
      cwd: repo.root,
      env: probeEnv(repo, "cancel"),
    });
    expect(cancelled.stdout).toContain('{"error":"ApproveNotConfirmed"}');
  });

  test("prefers a global security key over Touch ID", async () => {
    const fixture = skSignerFixture(repo.parent, skKey("ecdsa"));
    await repo.git("config", "--global", "gpg.format", "ssh");
    await repo.git("config", "--global", "user.signingkey", fixture.keyPath);
    await repo.git("config", "--global", "gpg.ssh.program", fixture.program);
    const result = await runProcess([process.execPath, PROBE_ENTRY], { cwd: repo.root, env: probeEnv(repo, "accept") });
    expect(result.stdout).toContain('{"method":"key"}');
    expect(result.stderr).toContain(PROBE_SCREEN);
    expect(result.exitCode).toBe(0);
  });
});

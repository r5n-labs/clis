import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { TERMINAL_PROMPT } from "../../src/services/presence/terminal";
import { createRepo, perTestRepo, type TestRepo } from "../helpers/git-repo";
import { PROBE_ENTRY, PROBE_LINE, TEST_PRESENCE_VARIABLE, type TestPresence } from "../helpers/presence";
import { ENTER } from "../helpers/pty";
import { skKey } from "../helpers/sk-signature";
import { skSignerFixture } from "../helpers/sk-signer";

type ProbeRun = { exitCode: number; transcript: string };

const COLUMNS = 100;
const ROWS = 24;
const WAIT_MS = 10_000;
const POLL_MS = 10;
const KEY_DELAY_MS = 40;
const CTRL_C = "\u0003";
const CTRL_D = "\u0004";
const BACKSPACE = "\u007f";
const DISCARDED = /Discarded \d+ bytes typed before the prompt/;
const PRINTED = /\{"(?:method|error)":"[A-Za-z-]+"\}/;
const CONFIRMED = { exitCode: 0, printed: '{"method":"terminal"}' };
const REFUSED = { exitCode: 1, printed: '{"error":"ApproveNotConfirmed"}' };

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

async function probeInTerminal(
  target: TestRepo,
  answer: readonly string[],
  typedAhead: readonly string[] = [],
): Promise<ProbeRun> {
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
    for (const keys of typedAhead) terminal.write(keys);
    await waitFor(() => Bun.stripANSI(transcript), TERMINAL_PROMPT.trim());
    for (const keys of answer) {
      terminal.write(keys);
      await Bun.sleep(KEY_DELAY_MS);
    }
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

describe("the terminal line", () => {
  test("shows what it confirms and accepts y", async () => {
    const run = await probeInTerminal(repo, ["y", ENTER]);
    expect(run.transcript).toContain(PROBE_LINE);
    expect(outcome(run)).toEqual(CONFIRMED);
  });

  test("accepts yes in any case", async () => {
    expect(outcome(await probeInTerminal(repo, ["Y", "E", "S", ENTER]))).toEqual(CONFIRMED);
  });

  test("accepts an answer corrected with Backspace", async () => {
    expect(outcome(await probeInTerminal(repo, ["n", BACKSPACE, "y", ENTER]))).toEqual(CONFIRMED);
  });

  test("refuses n", async () => {
    const run = await probeInTerminal(repo, ["n", ENTER]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain('the answer "n" is not y or yes');
  });

  test("refuses an empty line, so No is the default", async () => {
    const run = await probeInTerminal(repo, [ENTER]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain("the answer was empty");
  });

  test("refuses a line that only contains --yes", async () => {
    const run = await probeInTerminal(repo, ["--yes", ENTER]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain('the answer "--yes" is not y or yes');
  });

  test("refuses Ctrl-C", async () => {
    const run = await probeInTerminal(repo, [CTRL_C]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain("the prompt was cancelled");
  });

  test("refuses Ctrl-D after a y", async () => {
    const run = await probeInTerminal(repo, ["y", CTRL_D]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain("the prompt was cancelled");
  });

  test("discards a y typed before the prompt, so it does not answer", async () => {
    const run = await probeInTerminal(repo, [ENTER], [`y${ENTER}`]);
    expect(run.transcript).toMatch(DISCARDED);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain("the answer was empty");
  });

  test("refuses a pasted y followed by a second line", async () => {
    const run = await probeInTerminal(repo, [`y${ENTER}ari next${ENTER}`]);
    expect(outcome(run)).toEqual(REFUSED);
    expect(run.transcript).toContain("which looks like a paste");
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
    expect(result.stderr).toContain("Touch your security key once to confirm.");
    expect(result.exitCode).toBe(0);
  });
});

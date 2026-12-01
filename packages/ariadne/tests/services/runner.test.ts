import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "../../src/services/runner";

const TIMEOUT_SECONDS = 10;
const SHORT_TIMEOUT_SECONDS = 0.5;
const PROMPT_RETURN_MS = 5000;
const TAIL_BYTES = 8192;
const REAP_WAIT_MS = 2000;
const POLL_MS = 20;

let directory: string;

beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "ari-")));
});

afterEach(() => {
  rmSync(directory, { force: true, recursive: true });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function reaped(pid: number): Promise<boolean> {
  const deadline = performance.now() + REAP_WAIT_MS;
  while (alive(pid) && performance.now() < deadline) await Bun.sleep(POLL_MS);
  return !alive(pid);
}

describe("runCommand", () => {
  test("captures stdout and stderr in order, with the exit status, in the given directory", async () => {
    const command = "pwd; echo err >&2; exit 3";

    const outcome = await runCommand(command, { cwd: directory, timeoutSeconds: TIMEOUT_SECONDS });

    const output = `${directory}\nerr\n`;
    expect(outcome).toMatchObject({ command, exitCode: 3, outputTail: `${directory}\nerr`, timedOut: false });
    expect(outcome.outputSha256).toBe(createHash("sha256").update(output).digest("hex"));
  });

  test("kills the whole process group when the timeout expires", async () => {
    const started = performance.now();

    const outcome = await runCommand("sleep 30 & echo $!; wait", {
      cwd: directory,
      timeoutSeconds: SHORT_TIMEOUT_SECONDS,
    });

    const grandchild = Number(outcome.outputTail);
    expect(outcome.timedOut).toBe(true);
    expect(outcome.exitCode).toBeNull();
    expect(performance.now() - started).toBeLessThan(PROMPT_RETURN_MS);
    expect(Number.isInteger(grandchild)).toBe(true);
    expect(await reaped(grandchild)).toBe(true);
  });

  test("returns once the command exits and stops a background process that keeps its output open", async () => {
    const started = performance.now();

    const outcome = await runCommand("sleep 30 & echo $!", { cwd: directory, timeoutSeconds: TIMEOUT_SECONDS });

    const straggler = Number(outcome.outputTail);
    expect(outcome).toMatchObject({ exitCode: 0, timedOut: false });
    expect(performance.now() - started).toBeLessThan(PROMPT_RETURN_MS);
    expect(Number.isInteger(straggler)).toBe(true);
    expect(await reaped(straggler)).toBe(true);
  });

  test("stops a background process that redirected its output once the command exits", async () => {
    const outcome = await runCommand("sleep 30 >/dev/null 2>&1 & echo $!", {
      cwd: directory,
      timeoutSeconds: TIMEOUT_SECONDS,
    });

    const detached = Number(outcome.outputTail);
    expect(outcome).toMatchObject({ exitCode: 0, timedOut: false });
    expect(Number.isInteger(detached)).toBe(true);
    expect(await reaped(detached)).toBe(true);
  });

  test("records the outcome when only a process it may not signal is left in the group", async () => {
    const zombieInGroup = `perl -MPOSIX -e 'exit 0 if !fork; POSIX::setsid(); sleep 2' >/dev/null 2>&1 & sleep 0.5; exit 3`;

    const outcome = await runCommand(zombieInGroup, { cwd: directory, timeoutSeconds: TIMEOUT_SECONDS });

    expect(outcome).toMatchObject({ exitCode: 3, timedOut: false });
  });

  test("treats a timeout beyond the timer limit as effectively unlimited", async () => {
    const outcome = await runCommand("sleep 0.2; echo finished", { cwd: directory, timeoutSeconds: 3_000_000 });

    expect(outcome).toMatchObject({ exitCode: 0, outputTail: "finished", timedOut: false });
  });

  test("keeps only the last 60 lines of output", async () => {
    const outcome = await runCommand("seq 1 100", { cwd: directory, timeoutSeconds: TIMEOUT_SECONDS });

    const expected = Array.from({ length: 60 }, (_, index) => String(index + 41)).join("\n");
    expect(outcome.outputTail).toBe(expected);
  });

  test("caps the tail at 8 KB without splitting a UTF-8 character", async () => {
    const text = `${"é".repeat(5000)}a`;
    writeFileSync(join(directory, "wide.txt"), text);

    const outcome = await runCommand("cat wide.txt", { cwd: directory, timeoutSeconds: TIMEOUT_SECONDS });

    expect(outcome.outputTail).toBe(`${"é".repeat(4095)}a`);
    expect(Buffer.byteLength(outcome.outputTail)).toBeLessThanOrEqual(TAIL_BYTES);
    expect(outcome.outputSha256).toBe(createHash("sha256").update(text).digest("hex"));
  });
});

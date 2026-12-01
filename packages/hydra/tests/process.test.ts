import { expect, test } from "bun:test";
import { runProcess } from "../src/drivers/process";

const KEPT = 16;

test("runProcess keeps only the tail of each stream once the output passes its limit", async () => {
  const script =
    "process.stdout.write('a'.repeat(1_000_000) + 'end'); process.stderr.write('b'.repeat(500_000) + 'err')";

  const result = await runProcess([process.execPath, "-e", script], { maxOutputChars: KEPT, timeoutMs: 20_000 });

  expect(result).toEqual({
    exitCode: 0,
    stderr: `${"b".repeat(KEPT - 3)}err`,
    stdout: `${"a".repeat(KEPT - 3)}end`,
    timedOut: false,
  });
});

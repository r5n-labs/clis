import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "./test-support";

const TEST_SETUP = join(import.meta.dir, "../../test-setup.ts");
const FIXTURE_FILES = ["first.test.ts", "second.test.ts"];
const EXPLICIT_TIMEOUT_MS = 1_000;
const BUN_DEFAULT_TIMEOUT_MS = 5_000;
const PRELOAD_TIMEOUT_MS = 30_000;
const SLOW_TEST_MS = 6_000;
const PARALLEL = "--parallel=2";
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const ALLOW_EVERYTHING = ["-p", "(version 1)(allow default)"];
const canSandbox = spawnSync(SANDBOX_EXEC, [...ALLOW_EVERYTHING, "/usr/bin/true"]).status === 0;
const MISSING_COMMAND_LINE =
  process.platform === "darwin"
    ? { platform: "linux", source: "/proc/self/cmdline" }
    : { platform: "darwin", source: "/usr/lib/libSystem.B.dylib" };

const reportedTimeouts = (stderr: string) =>
  Array.from(stderr.matchAll(/this test timed out after (\d+)ms/g), ([, milliseconds]) => Number(milliseconds));

let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "test-timeout-"));
  for (const file of FIXTURE_FILES) {
    writeFileSync(
      join(fixture, file),
      `import { test } from "bun:test";
test("${file}", () => Bun.sleep(${SLOW_TEST_MS}));
`,
    );
  }
});

afterEach(() => rmSync(fixture, { force: true, recursive: true }));

const runFixture = (flags: string[], launcher: string[] = []) =>
  runProcess([...launcher, process.execPath, "test", "--preload", TEST_SETUP, ...FIXTURE_FILES, ...flags], {
    cwd: fixture,
    env: process.env,
  });

test.each([
  ["in parallel workers", [PARALLEL, "--timeout", String(EXPLICIT_TIMEOUT_MS)]],
  ["in parallel workers, written with an equals sign", [PARALLEL, `--timeout=${EXPLICIT_TIMEOUT_MS}`]],
  ["in one process", ["--timeout", String(EXPLICIT_TIMEOUT_MS)]],
])("an explicit --timeout limits every test file %s", async (_mode, flags) => {
  const { exitCode, stderr } = await runFixture(flags);

  expect(reportedTimeouts(stderr)).toEqual(FIXTURE_FILES.map(() => EXPLICIT_TIMEOUT_MS));
  expect(exitCode).toBe(1);
});

test.each([
  ["no --timeout", [PARALLEL]],
  ["Bun's own default as --timeout", [PARALLEL, "--timeout", String(BUN_DEFAULT_TIMEOUT_MS)]],
])("every parallel worker keeps the preload's longer default with %s", async (_flag, flags) => {
  const { exitCode, stderr } = await runFixture(flags);

  expect(stderr).toContain(`${FIXTURE_FILES.length} pass`);
  expect(exitCode).toBe(0);
});

test("one process without --timeout keeps the preload's default for its first file and Bun's own for the next", async () => {
  const { exitCode, stderr } = await runFixture([]);

  expect(stderr).toContain("1 pass");
  expect(stderr).toContain("(fail) second.test.ts");
  expect(reportedTimeouts(stderr)).toEqual([BUN_DEFAULT_TIMEOUT_MS]);
  expect(exitCode).toBe(1);
});

test.skipIf(!canSandbox).each([
  ["in parallel workers", [PARALLEL, "--timeout", String(EXPLICIT_TIMEOUT_MS)]],
  ["in one process", ["--timeout", String(EXPLICIT_TIMEOUT_MS)]],
])("an explicit --timeout limits every test file inside a macOS sandbox %s", async (_mode, flags) => {
  const { exitCode, stderr } = await runFixture(flags, [SANDBOX_EXEC, ...ALLOW_EVERYTHING]);

  expect(reportedTimeouts(stderr)).toEqual(FIXTURE_FILES.map(() => EXPLICIT_TIMEOUT_MS));
  expect(exitCode).toBe(1);
});

test("a run that cannot read its command line keeps the preload's default and says so", async () => {
  const { exitCode, stderr } = await runFixture([
    "--define",
    `process.platform="${MISSING_COMMAND_LINE.platform}"`,
    PARALLEL,
    "--timeout",
    String(EXPLICIT_TIMEOUT_MS),
  ]);

  expect(stderr).toContain(`an explicit --timeout gives way to ${PRELOAD_TIMEOUT_MS} ms`);
  expect(stderr).toContain(MISSING_COMMAND_LINE.source);
  expect(stderr).toContain(`${FIXTURE_FILES.length} pass`);
  expect(exitCode).toBe(0);
});

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  demo,
  demoInTerminal,
  demoIntoReader,
  demoWithStdoutFile,
  jsonDocument,
  runScript,
  UNFINISHED,
} from "./helpers/demo";

const CONNECTION_EXIT_CODE = 7;
const BIG_RESULT_ITEMS = 50_000;
const CHATTER_PAUSE_MS = 50;
const RENDERED = ["connection lost", "try again", "caused by: reset"];
const FAILURE_DOCUMENT = jsonDocument({
  error: {
    _tag: "Exit",
    message: "connection lost",
    hint: "try again",
    exitCode: CONNECTION_EXIT_CODE,
    causes: ["reset"],
  },
});

describe("an error outside the command's own promise", () => {
  test.each([
    { argv: ["detached"], stdout: "" },
    { argv: ["detached", "--reject"], stdout: "" },
    { argv: ["detached", "--json"], stdout: FAILURE_DOCUMENT },
    { argv: ["detached", "--reject", "--json"], stdout: FAILURE_DOCUMENT },
    { argv: ["detached", "--emit", "--json"], stdout: jsonDocument({ emitted: true }) },
    { argv: ["detached", "--emit", "--no-wait", "--json"], stdout: jsonDocument({ emitted: true }) },
    { argv: ["detached", "--emit", "--no-wait", "--reject", "--json"], stdout: jsonDocument({ emitted: true }) },
  ])("ends the CLI like any other failure: $argv", ({ argv, stdout }) => {
    const result = demo(argv);

    expect(result).toMatchObject({ exitCode: CONNECTION_EXIT_CODE, stdout });
    for (const line of RENDERED) expect(result.stderr).toContain(line);
    expect(result.stderr).not.toContain("    at ");
  });

  test.each([
    { argv: ["settle"], stdout: "" },
    { argv: ["settle", "--json"], stdout: FAILURE_DOCUMENT },
  ])("is the only outcome when the command settles in the same tick: $argv", ({ argv, stdout }) => {
    expect(demoWithStdoutFile(argv)).toMatchObject({ exitCode: CONNECTION_EXIT_CODE, stdout });
  });

  test("ends a command that is still running even when the reader of stdout has stalled", () => {
    const directory = mkdtempSync(join(tmpdir(), "r5n-core-overrun-"));
    const file = join(directory, "finished.txt");
    try {
      const { exitCode } = demoIntoReader(["overrun", "--file", file], "sleep 2; cat");

      expect(exitCode).toBe(CONNECTION_EXIT_CODE);
      expect(existsSync(file)).toBe(false);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});

test("fails instead of ending with 0 when a command can no longer finish", () => {
  const message = "The command stopped before it finished because nothing was left for it to wait for";

  expect(runScript(UNFINISHED, ["wait", "--json"])).toMatchObject({
    exitCode: 1,
    stdout: jsonDocument({ error: { _tag: "Error", message, exitCode: 1, causes: [] } }),
  });
});

describe("a reader that is slow or goes away", () => {
  test("waits for a slow reader to take the whole document before exiting with the failure code", () => {
    const { exitCode, stdout } = demoIntoReader(["big", "--json"], "sleep 2.5; cat");

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toHaveLength(BIG_RESULT_ITEMS);
  });

  test("keeps a command's exit code when the reader of stderr goes away", () => {
    expect(demoIntoReader(["chatter"], "head -c 10", "stderr")).toMatchObject({
      exitCode: 0,
      stdout: "chatter finished\n",
    });
  });

  test.each(["log", "spinner", "stderr"])("finishes the work when the terminal goes away: %s", async (channel) => {
    const argv = ["chatter", "--channel", channel, "--pause", String(CHATTER_PAUSE_MS)];
    const cli = demoInTerminal(argv, { ignoreHangUp: true });

    await cli.waitFor("progress");
    cli.hangUp();

    expect(await cli.exited()).toBe(0);
  });

  test("exits with the command's code when the command already closed stdout", () => {
    expect(demo(["hangup"])).toMatchObject({ exitCode: CONNECTION_EXIT_CODE, stderr: "" });
  });
});

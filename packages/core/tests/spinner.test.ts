import { describe, expect, test } from "bun:test";
import { DEMO_CLI, demo, demoInTerminal, demoWithStdin } from "./helpers/demo";

const ESCAPE = "\x1b";
const STARTED = "Packing";
const SETTLE_MS = 20;
const LONGER_THAN_AN_ESCAPE_SEQUENCE_MS = 1_500;

describe("spinner", () => {
  test("writes one plain line for each step when its output is not a terminal", () => {
    expect(demo(["work"])).toMatchObject({
      exitCode: 0,
      stderr: "",
      stdout: "│\n◒  Packing...\n◒  Publishing...\n◇  Published\nwork finished after \n",
    });
  });

  test("leaves piped stdin to the command", () => {
    expect(demoWithStdin(["work"], "payload\x1b").stdout).toEndWith("work finished after payload\x1b\n");
  });

  test.each(["SIGINT", "SIGTERM"] as const)("lets %s end the command instead of only reporting it", async (signal) => {
    const child = Bun.spawn([process.execPath, DEMO_CLI, "work"], {
      stderr: "ignore",
      stdin: "ignore",
      stdout: "pipe",
    });
    const reader = child.stdout.getReader();
    let output = "";
    while (!output.includes(STARTED)) output += new TextDecoder().decode((await reader.read()).value);

    await Bun.sleep(SETTLE_MS);
    child.kill(signal);
    await child.exited;

    expect(child.signalCode).toBe(signal);
  });

  test("ignores keys pressed on a terminal while the command works", async () => {
    const cli = demoInTerminal(["work", "--pause", String(LONGER_THAN_AN_ESCAPE_SEQUENCE_MS)]);

    await cli.waitFor(STARTED);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("◇  Published");
    expect(cli.output()).toContain("work finished");
  });

  test("marks the step that was running when the command failed", () => {
    expect(demo(["spin"])).toMatchObject({ exitCode: 1, stdout: "│\n◒  working...\n▲  working\n" });
  });
});

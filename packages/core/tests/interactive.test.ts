import { describe, expect, test } from "bun:test";
import { canPrompt } from "../index";
import { demoInTerminal } from "./helpers/demo";

const MENU_PROMPT = "What would you like to do?";
const DOWN = "\x1b[B";
const UP = "\x1b[A";
const ENTER = "\r";
const ESCAPE = "\x1b";
const USAGE_EXIT_CODE = 2;

describe("interactive mode on a terminal", () => {
  test("shows an Exit from a menu command, returns to the menu and closes with 0 on Escape", async () => {
    const cli = demoInTerminal(["--interactive"]);

    await cli.waitFor(MENU_PROMPT);
    cli.press(DOWN);
    cli.press(ENTER);
    await cli.waitFor("caused by: root cause");
    await cli.waitFor(MENU_PROMPT, 3);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("command failed");
    expect(cli.output()).toContain("Bye from demo");
  });

  test("offers the own run of a command that also has subcommands as its first entry", async () => {
    const cli = demoInTerminal(["--interactive"]);

    await cli.waitFor(MENU_PROMPT);
    cli.press(UP);
    cli.press(UP);
    cli.press(UP);
    cli.press(ENTER);
    await cli.waitFor("Open the notes editor", 2);
    cli.press(ENTER);
    await cli.waitFor("notes editor opened");
    await cli.waitFor("notes:", 3);
    cli.press(ESCAPE);
    await cli.waitFor(MENU_PROMPT, 3);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).not.toContain("notes cleared");
  });

  test("refuses a menu command whose required positional is missing", async () => {
    const cli = demoInTerminal(["--interactive"]);

    await cli.waitFor(MENU_PROMPT);
    cli.press(ENTER);
    await cli.waitFor("Missing required argument: <name>");
    await cli.waitFor(MENU_PROMPT, 3);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).not.toContain("stray log");
  });

  test("lets a prompting command without positionals ask on a terminal", async () => {
    const cli = demoInTerminal(["ask"]);

    await cli.waitFor("Proceed?");
    cli.press(ENTER);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("interactive=true");
  });

  test("reports a command as non-interactive when only stdout is a terminal", async () => {
    const cli = demoInTerminal(["wizard"], { stdinFromNull: true });

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("interactive=false proceed=false canPrompt=false");
  });

  test("lets commands check that stdin and stdout are terminals before prompting", async () => {
    const cli = demoInTerminal(["wizard"]);

    await cli.waitFor("Continue?");
    cli.press(ENTER);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("interactive=true proceed=true canPrompt=true");
  });

  test("reports that a JSON context cannot prompt", () => {
    expect(canPrompt({ json: true })).toBe(false);
  });

  test("refuses to prompt in JSON mode even on a terminal", async () => {
    const cli = demoInTerminal(["ask", "--json"]);

    expect(await cli.exited()).toBe(USAGE_EXIT_CODE);
    expect(cli.output()).toContain("Cannot prompt for Proceed? without a terminal");
  });
});

import { describe, expect, test } from "bun:test";
import { canPrompt } from "../index";
import { type DemoTerminal, demoInTerminal, GUIDED_CLI } from "./helpers/demo";

const MENU_PROMPT = "What would you like to do?";
const DOWN = "\x1b[B";
const UP = "\x1b[A";
const ENTER = "\r";
const ESCAPE = "\x1b";
const CTRL_D = "\x04";
const USAGE_EXIT_CODE = 2;
const MORE_PROMPT = "More commands:";

function guidedMenu(mode: string): DemoTerminal {
  return demoInTerminal(["--interactive"], { env: { GUIDED_SUGGEST: mode }, script: GUIDED_CLI });
}

function occurrences(output: string, text: string): number {
  return output.split(text).length - 1;
}

function pressEach(cli: DemoTerminal, ...keys: string[]): void {
  for (const key of keys) cli.press(key);
}

async function pressAndWait(cli: DemoTerminal, key: string, text: string): Promise<void> {
  const seen = occurrences(cli.output(), text);
  cli.press(key);
  await cli.waitFor(text, seen + 1);
}

async function waitAfter(cli: DemoTerminal, marker: string, text: string): Promise<void> {
  await cli.waitFor(marker);
  const output = cli.output();
  await cli.waitFor(text, occurrences(output.slice(0, output.lastIndexOf(marker)), text) + 1);
}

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

  test.each([
    { keys: CTRL_D, kind: "confirm" },
    { keys: CTRL_D, kind: "text" },
    { keys: CTRL_D, kind: "select" },
    { keys: CTRL_D, kind: "multiselect" },
    { keys: `j${CTRL_D}`, kind: "select" },
  ])("treats Ctrl-D as a dismissed $kind prompt after %j", async ({ keys, kind }) => {
    const cli = demoInTerminal(["ask", "--kind", kind]);

    await cli.waitFor("Proceed?");
    cli.press(keys);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).not.toContain("answer=");
  });

  test("keeps the text typed before Ctrl-D", async () => {
    const cli = demoInTerminal(["ask", "--kind", "text"]);

    await cli.waitFor("Proceed?");
    cli.press(`Ada${CTRL_D}${ENTER}`);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("answer=Ada");
  });

  test("leaves a submenu and then the menu on Ctrl-D", async () => {
    const cli = demoInTerminal(["--interactive"]);

    await cli.waitFor(MENU_PROMPT);
    cli.press(UP);
    cli.press(UP);
    cli.press(ENTER);
    await cli.waitFor("stone:");
    cli.press(CTRL_D);
    await cli.waitFor(MENU_PROMPT, 3);
    cli.press(CTRL_D);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("Bye from demo");
  });

  test("dismisses every open menu when the terminal goes away", async () => {
    const cli = demoInTerminal(["--interactive"], { ignoreHangUp: true });

    await cli.waitFor(MENU_PROMPT);
    cli.press(UP);
    cli.press(UP);
    cli.press(ENTER);
    await cli.waitFor("stone:");
    cli.hangUp();

    expect(await cli.exited()).toBe(0);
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

describe("the guided menu", () => {
  test("shows the suggestions before the first select and the advanced commands under More commands", async () => {
    const cli = guidedMenu("ok");

    await cli.waitFor(MENU_PROMPT);
    const opening = cli.output();
    expect(opening).toContain("Suggested");
    expect(opening.indexOf("guided start --create")).toBeLessThan(opening.indexOf(MENU_PROMPT));
    expect(opening).toContain("No runner is configured here");
    expect(opening).toContain("More commands");
    expect(opening).not.toContain("doctor");

    pressEach(cli, DOWN, DOWN, DOWN);
    await pressAndWait(cli, ENTER, MORE_PROMPT);
    pressEach(cli, DOWN, ENTER);
    await waitAfter(cli, "ran guided doctor", MORE_PROMPT);
    await pressAndWait(cli, ESCAPE, MENU_PROMPT);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("config");
    expect(cli.output()).toContain("Bye from guided");
    expect(cli.output()).not.toContain("supervise");
  });

  test("splits the subcommands of a group the same way and never lists internal ones", async () => {
    const cli = guidedMenu("ok");

    await cli.waitFor(MENU_PROMPT);
    pressEach(cli, DOWN, DOWN);
    await pressAndWait(cli, ENTER, "stone:");
    await cli.waitFor("merge");
    expect(cli.output()).not.toContain("delete");

    pressEach(cli, DOWN, DOWN);
    await pressAndWait(cli, ENTER, MORE_PROMPT);
    cli.press(ENTER);
    await waitAfter(cli, "ran guided stone delete", MORE_PROMPT);
    await pressAndWait(cli, ESCAPE, "stone:");
    await pressAndWait(cli, ESCAPE, MENU_PROMPT);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).not.toContain("repair");
    expect(cli.output()).not.toContain("supervise");
  });

  test("keeps the menu and the chosen command on stdout after the hook ran", async () => {
    const cli = demoInTerminal(["--interactive"], {
      env: { GUIDED_SUGGEST: "ok" },
      script: GUIDED_CLI,
      stderrToNull: true,
    });

    await cli.waitFor(MENU_PROMPT);
    expect(cli.output()).toContain("No runner is configured here");
    cli.press(ENTER);
    await waitAfter(cli, "ran guided start", MENU_PROMPT);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("Bye from guided");
  });

  test("opens without the note when the hook fails", async () => {
    const cli = guidedMenu("throw");

    await cli.waitFor(MENU_PROMPT);
    cli.press(ENTER);
    await waitAfter(cli, "ran guided start", MENU_PROMPT);
    cli.press(ESCAPE);

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).not.toContain("Suggested");
  });
});

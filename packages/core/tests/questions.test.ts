import { describe, expect, test } from "bun:test";
import { until } from "../testing";
import { type DemoTerminal, demoInTerminal, QUESTIONS_CLI } from "./helpers/demo";

const ENTER = "\r";
const ESCAPE = "\x1b";
const CTRL_C = "\x03";
const ALL = "a";
const WIDE = 100;
const NARROW = 40;
const TIMEOUT_MS = 20_000;
const FRAME_END = "└";
const FRAMED = /^(?:[│└]|[◆◇▲■] {2}\S)/;
const COLOUR = new RegExp(`${ESCAPE}\\[[\\d;]*m`);
const TYPED = "Plain text with a table of every source, for the whole team";

const KEYS = [
  { keys: "Enter confirm · Esc cancel", kind: "confirm", question: "Send the report to everybody who asked for it?" },
  { keys: "Enter submit · Esc cancel", kind: "text", question: "Your answer to write-the-report" },
  {
    keys: "↑↓ navigate · Enter select · Esc cancel",
    kind: "select",
    question: "Which part of the report comes first?",
  },
  {
    keys: "↑↓ navigate · Space toggle · a all · Enter confirm · Esc cancel",
    kind: "multiselect",
    question: "Which parts of the report do you want?",
  },
];

const OPEN_TEXT = [
  "│",
  "◆  Your answer to write-the-report",
  "│  question: Which format does the",
  "│  report have, and who reads it?",
  "│  _",
  "│  Enter submit · Esc cancel",
  "└",
];
const ANSWERED_TEXT = [
  "│",
  "◇  Your answer to write-the-report",
  "│  question: Which format does the",
  "│  report have, and who reads it?",
  "│  Plain text with a table of every",
  "│  source, for the whole team",
];
const OPEN_LIST = [
  "│",
  "◆  Which parts of the report do you",
  "│  want?",
  "│  ◻ Everything (the whole report, with",
  "│  every source that it was made from)",
  "│  ◻ Nothing",
  "│  ↑↓ navigate · Space toggle · a all ·",
  "│  Enter confirm · Esc cancel",
  "└",
];
const ANSWERED_FORM = [
  ...ANSWERED_TEXT,
  "│",
  "◇  Which parts of the report do you",
  "│  want?",
  "│  Everything, Nothing",
  "│",
  "◇  Which part of the report comes first?",
  "│  Everything",
  "│",
  "◇  Send the report to everybody who",
  "│  asked for it?",
  "│  Yes",
];

function ask(kinds: string, columns: number): DemoTerminal {
  return demoInTerminal(["form", "--kinds", kinds], { columns, script: QUESTIONS_CLI });
}

async function shows(cli: DemoTerminal, text: string, last = FRAME_END): Promise<string[]> {
  const isShown = () => cli.screen().at(-1) === last && cli.screen().some((row) => row.includes(text));
  try {
    await until(isShown, text, { timeoutMs: TIMEOUT_MS });
  } catch (cause) {
    throw new Error(`The terminal never showed '${text}':\n${cli.screen().join("\n")}`, { cause });
  }
  return cli.screen();
}

describe("the keys of a question", () => {
  test.each(KEYS)("are the last row in the frame of an open $kind, and go with the answer", async (asked) => {
    const cli = ask(asked.kind, WIDE);

    const open = await shows(cli, `◆  ${asked.question}`);
    cli.press(asked.kind === "text" ? `Ada${ENTER}` : `${ALL}${ENTER}`);

    expect(await cli.exited()).toBe(0);
    expect(open.slice(0, 2)).toEqual(["│", `◆  ${asked.question}`]);
    expect(open.slice(-2)).toEqual([`│  ${asked.keys}`, FRAME_END]);
    expect(cli.screen()).toContain(`◇  ${asked.question}`);
    expect(cli.screen().join("\n")).not.toContain("Esc cancel");
    expect(cli.raw()).not.toMatch(COLOUR);
  });

  test.each([
    { key: ESCAPE, name: "Esc" },
    { key: CTRL_C, name: "Ctrl-C" },
  ])("go when $name dismisses the question", async ({ key }) => {
    const cli = ask("text,confirm", WIDE);

    await shows(cli, "◆  Your answer");
    cli.press(key);

    expect(await cli.exited()).toBe(0);
    expect(cli.screen()).toEqual([
      "│",
      "■  Your answer to write-the-report",
      "│  question: Which format does the report have, and who reads it?",
      "│",
    ]);
  });
});

describe("a form in a narrow terminal", () => {
  test("keeps every row in the frame, and each question in place while it is redrawn", async () => {
    const cli = ask("text,multiselect,select,confirm", NARROW);
    const screens: string[][] = [];

    screens.push(await shows(cli, "◆  Your answer"));
    cli.press(TYPED);
    screens.push(await shows(cli, "whole team█"));
    cli.press(ENTER);
    screens.push(await shows(cli, "◆  Which parts"));
    cli.press(ALL);
    screens.push(await shows(cli, "◼ Nothing"));
    cli.press(ENTER);
    screens.push(await shows(cli, "◆  Which part of"));
    cli.press(ENTER);
    screens.push(await shows(cli, "◆  Send the report"));
    cli.press(ENTER);

    expect(await cli.exited()).toBe(0);
    expect(screens[0]).toEqual(OPEN_TEXT);
    expect(screens[2]).toEqual([...ANSWERED_TEXT, ...OPEN_LIST]);
    expect(screens.flat().filter((row) => !FRAMED.test(row))).toEqual([]);
    expect(cli.screen().slice(0, ANSWERED_FORM.length)).toEqual(ANSWERED_FORM);
    expect(cli.screen()[ANSWERED_FORM.length]).toStartWith("answers=");
  });

  test("keeps the keys between a refused text and the complaint about it", async () => {
    const cli = ask("text", NARROW);

    await shows(cli, "◆  Your answer");
    cli.press(ENTER);
    const refused = await shows(cli, "▲  Your answer", "    Esc to leave the form");
    cli.press("A");
    const open = await shows(cli, "A█");
    cli.press(ENTER);

    expect(await cli.exited()).toBe(0);
    expect(refused).toEqual([
      ...OPEN_TEXT.slice(0, -1).map((row) => row.replace("◆", "▲")),
      "└  Type at least one character, or press",
      "    Esc to leave the form",
    ]);
    expect(open).toEqual(OPEN_TEXT.map((row) => row.replace("_", "A█")));
  });
});

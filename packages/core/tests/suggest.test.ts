import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guided } from "./helpers/demo";

const SUGGESTIONS = [
  { command: "guided start --create", reason: "No runner is configured here" },
  { command: "guided status", reason: "Two runners are registered" },
];
const SUGGESTED_SECTION = `Suggested:
  guided start --create  No runner is configured here
  guided status          Two runners are registered
`;
const SANITISED = [
  { command: "guided status", reason: "bell\\u0007 tab\\u0009 return\\u000d line\\u000aCommands:\\u000a  fake  row" },
  { command: "guided doctor", reason: "\\u001b[2Kerased" },
];
const GLOBAL_HELP_FORMS = [[[]], [["--help"]], [["help"]], [["help", "--all"]]];
const JSON_HELP_FORMS = [[["--help", "--json"]], [["help", "--json"]], [["help", "--all", "--json"]]];

function sectionLines(stdout: string, header: string): string[] {
  const start = stdout.indexOf(`${header}\n`);
  const end = stdout.indexOf("\n\n", start);
  return stdout.slice(start + header.length + 1, end).split("\n");
}

describe("suggestions in help", () => {
  test.each(GLOBAL_HELP_FORMS)("prints them between the description and Usage for %j", (argv) => {
    const result = guided(argv, { GUIDED_SUGGEST: "ok" });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toStartWith(`Guided v2.0.0\nA guided demo CLI\n\n${SUGGESTED_SECTION}\nUsage:\n`);
  });

  test.each(JSON_HELP_FORMS)("carries the same entries in the CLI document for %j", (argv) => {
    const result = guided(argv, { GUIDED_SUGGEST: "ok" });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).suggestions).toEqual(SUGGESTIONS);
  });

  test("accepts a hook that answers asynchronously within the budget", () => {
    expect(JSON.parse(guided(["--help", "--json"], { GUIDED_SUGGEST: "async" }).stdout).suggestions).toEqual(
      SUGGESTIONS,
    );
  });

  test("keeps only the first three entries", () => {
    const env = { GUIDED_SUGGEST: "many" };
    const expected = ["guided start 0", "guided start 1", "guided start 2"];

    expect(JSON.parse(guided(["--help", "--json"], env).stdout).suggestions.map(commandOf)).toEqual(expected);
    expect(sectionLines(guided([], env).stdout, "Suggested:")).toEqual([
      "  guided start 0  entry 0",
      "  guided start 1  entry 1",
      "  guided start 2  entry 2",
    ]);
  });

  test("reduces every entry to one line with colours removed and other control characters escaped", () => {
    const env = { GUIDED_SUGGEST: "control" };
    const text = guided([], env).stdout;

    expect(JSON.parse(guided(["--help", "--json"], env).stdout).suggestions).toEqual(SANITISED);
    expect(sectionLines(text, "Suggested:")).toEqual(SANITISED.map(({ command, reason }) => `  ${command}  ${reason}`));
    expect(text.split("\n").filter((line) => line.includes("fake  row"))).toHaveLength(1);
    expect(text.match(/^Commands:$/gm)).toHaveLength(1);
    expect(text).not.toContain("\x1b");
    expect(text).not.toContain("\x07");
    expect(text).not.toContain("\r");
    expect(text).not.toContain("\t");
  });

  test("drops a list with an empty command", () => {
    expect(JSON.parse(guided(["--help", "--json"], { GUIDED_SUGGEST: "empty" }).stdout).suggestions).toEqual([]);
  });
});

describe("when the hook runs", () => {
  let directory = "";
  let log = "";

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "r5n-core-suggest-")));
    log = join(directory, "calls.jsonl");
  });

  afterEach(() => {
    rmSync(directory, { force: true, recursive: true });
  });

  function calls(): unknown[] {
    if (!existsSync(log)) return [];
    return readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line): unknown => JSON.parse(line));
  }

  test("passes the CLI info, the config manager and the working directory", () => {
    const config = join(directory, "config.json");
    const env = { GUIDED_CONFIG: config, GUIDED_SUGGEST: "context", GUIDED_SUGGEST_LOG: log };
    const result = guided(["--help", "--json"], env, directory);

    expect(calls()).toEqual([{ bin: "guided", config, cwd: directory }]);
    expect(JSON.parse(result.stdout).suggestions).toEqual([
      { command: "guided status", reason: `${directory} ${config}` },
    ]);
  });

  test.each([...GLOBAL_HELP_FORMS, ...JSON_HELP_FORMS])("calls it once for %j", (argv) => {
    expect(guided(argv, { GUIDED_SUGGEST: "ok", GUIDED_SUGGEST_LOG: log }, directory).exitCode).toBe(0);
    expect(calls()).toHaveLength(1);
  });

  test.each([
    [["stone", "--help"]],
    [["stone", "--help", "--json"]],
    [["help", "stone"]],
    [["help", "stone", "--json"]],
    [["--version"]],
    [["--version", "--json"]],
    [["status"]],
    [["status", "--json"]],
    [["stone", "0001"]],
  ])("never calls it for %j", (argv) => {
    expect(guided(argv, { GUIDED_SUGGEST: "ok", GUIDED_SUGGEST_LOG: log }, directory).exitCode).toBe(0);
    expect(calls()).toEqual([]);
  });
});

function commandOf({ command }: { command: string }): string {
  return command;
}

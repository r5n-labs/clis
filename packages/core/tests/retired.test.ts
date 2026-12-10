import { describe, expect, test } from "bun:test";
import { ConfigManager, createCommandFactory, defineCli, positionals, type RetiredCommand } from "../index";
import { MIGRATE_HINT } from "./fixtures/guided-commands";
import { guided } from "./helpers/demo";

const USAGE_EXIT_CODE = 2;
const CREATE = { hint: 'Run "guided start --create" instead.', message: '"guided create" was removed' };

type Removal = { hint: string; message: string };

function outcome(argv: readonly string[], { hint, message }: Removal) {
  const text = guided(argv);
  const json = guided([...argv, "--json"]);
  return {
    exitCodes: [text.exitCode, json.exitCode],
    rendered: [text.stderr.includes(message), text.stderr.includes(hint)],
    stdout: text.stdout,
    document: JSON.parse(json.stdout || "null"),
  };
}

function removed({ hint, message }: Removal) {
  return {
    exitCodes: [USAGE_EXIT_CODE, USAGE_EXIT_CODE],
    rendered: [true, true],
    stdout: "",
    document: { error: { _tag: "RetiredCommand", message, hint, exitCode: USAGE_EXIT_CODE, causes: [] } },
  };
}

describe("a retired command", () => {
  test.each([
    [["create"]],
    [["create", "--count", "3", "a", "b"]],
    [["create", "--bogus"]],
    [["help", "create"]],
    [["help", "--all", "create"]],
    [["create", "--help"]],
    [["-h", "create"]],
  ])("fails with exit 2, its replacement and the RetiredCommand tag: %j", (argv) => {
    expect(outcome(argv, CREATE)).toEqual(removed(CREATE));
  });

  test("names its own hint verbatim when it has no successor", () => {
    const migrate = { hint: MIGRATE_HINT, message: '"guided migrate" was removed' };

    expect(outcome(["migrate"], migrate)).toEqual(removed(migrate));
  });

  test.each([
    { argv: ["service", "print"], hint: 'Run "guided config" instead.', message: '"guided service print" was removed' },
    { argv: ["service", "status"], hint: 'Run "guided status" instead.', message: '"guided service" was removed' },
    { argv: ["service"], hint: 'Run "guided status" instead.', message: '"guided service" was removed' },
  ])("is matched by its longest path: $argv", ({ argv, ...expected }) => {
    expect(outcome(argv, expected)).toEqual(removed(expected));
  });

  test.each([[["stone", "list"]], [["stone", "-h", "list"]], [["stone", "list", "0001"]]])(
    "wins over the positional of a live command: %j",
    (argv) => {
      const list = { hint: 'Run "guided stone" instead.', message: '"guided stone list" was removed' };

      expect(outcome(argv, list)).toEqual(removed(list));
      expect(guided(["stone", "0001"])).toMatchObject({ exitCode: 0, stdout: "ran guided stone\n" });
    },
  );

  test.each([[["help", "stone", "--", "list"]], [["-h", "stone", "--", "list"]]])(
    "is not matched by words after --: %j",
    (argv) => {
      expect(guided(argv)).toMatchObject({ exitCode: 0, stdout: guided(["stone", "--help"]).stdout });
    },
  );

  test("is never listed in help", () => {
    const { stdout } = guided(["help", "--all"]);

    for (const name of ["create", "service", "migrate"]) expect(stdout).not.toContain(`  ${name}`);
  });
});

describe("retired definitions", () => {
  const defineCommand = createCommandFactory();
  const run = async () => {};
  const stone = defineCommand({
    description: "Stones",
    name: "stone",
    subcommands: [defineCommand({ description: "Show", name: "show", run })],
  });
  const exec = defineCommand({
    description: "Run a child",
    name: "exec",
    passthrough: true,
    positionals: positionals({ command: { required: true, variadic: true } }),
    run,
  });
  const config = new ConfigManager("/nonexistent/r5n-core-retired/config.json", {});

  function define(retired: readonly RetiredCommand[]) {
    return () => defineCli({ commands: [stone, exec], config, name: "test", retired });
  }

  test.each<{ case: string; retired: RetiredCommand[]; error: string }>([
    { case: "a word that is not a command name", error: "lower-case command name", retired: [entry("Stone list")] },
    { case: "an empty path", error: "lower-case command name", retired: [entry("")] },
    { case: "a doubled space", error: "lower-case command name", retired: [entry("stone  list")] },
    { case: "a live command path", error: "is a live command", retired: [entry("stone show")] },
    { case: "a live top-level command", error: "is a live command", retired: [entry("stone")] },
    { case: "a path under help", error: '"help" belongs to the framework', retired: [entry("help stone")] },
    { case: "a passthrough operand", error: 'extends the passthrough command "exec"', retired: [entry("exec ls")] },
    { case: "an empty replacement", error: "without a replacement", retired: [{ path: "old", replacement: " " }] },
    {
      case: "an empty hint",
      error: "with an empty hint",
      retired: [{ hint: "", path: "old", replacement: "test stone" }],
    },
    { case: "a duplicate path", error: "more than once", retired: [entry("old"), entry("old")] },
  ])("rejects $case when the CLI is defined", ({ retired, error }) => {
    expect(define(retired)).toThrow(error);
  });

  test("accepts paths that only extend a group or a positional", () => {
    expect(define([entry("stone list"), entry("old"), entry("stone show extra")])).not.toThrow();
  });
});

function entry(path: string): RetiredCommand {
  return { path, replacement: "test stone" };
}

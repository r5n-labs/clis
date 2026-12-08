import { describe, expect, test } from "bun:test";
import { GUIDED_TIERS, MIGRATE_HINT } from "./fixtures/guided-commands";
import { demo, demoInTerminal, demoIntoReader, demoWithStdoutFile, guided, jsonDocument } from "./helpers/demo";

const BIG_RESULT_ITEMS = 50_000;
const RETURNED_EXIT_CODE = 3;
const CUSTOM_EXIT_CODE = 7;
const OUT_OF_RANGE_EXIT_CODE = 256;
const USAGE_EXIT_CODE = 2;
const STRAY_OUTPUT = [
  "stray log",
  "table",
  "stray count: 1",
  "stray group",
  "stray dirxml",
  "stray trace",
  "stray console write",
  "framework log",
  "stray write",
];

const CLI_DOCUMENT_KEYS = [
  "name",
  "bin",
  "version",
  "description",
  "suggestions",
  "exitCodes",
  "options",
  "commands",
  "retired",
];

type DescribedCommand = { path: string; tier: string; commands: DescribedCommand[] };

function flatten(commands: readonly DescribedCommand[]): DescribedCommand[] {
  return commands.flatMap((command) => [command, ...flatten(command.commands)]);
}

const GREET_DESCRIPTION = {
  name: "greet",
  path: "demo greet",
  description: "Greet someone",
  tier: "primary",
  json: true,
  prompts: false,
  passthrough: false,
  positionals: [{ name: "name", required: true, variadic: false, description: "Who to greet" }],
  options: [
    { name: "loud", flag: "--loud", alias: "-l", type: "boolean", default: false, description: "Shout" },
    { name: "salutation", flag: "--salutation", type: "string", description: "Greeting to use" },
  ],
  examples: ["demo greet Ada", "demo greet Ada --json"],
  commands: [],
};

describe("JSON mode", () => {
  test.each([[["greet", "Ada", "--json"]], [["--json", "greet", "Ada"]], [["-j", "greet", "Ada", "--loud"]]])(
    "writes only the result to stdout and moves stray output to stderr: %j",
    (argv) => {
      const result = demo(argv);

      expect(result).toMatchObject({ exitCode: 0, stdout: jsonDocument({ message: "Hello, Ada" }) });
      for (const stray of STRAY_OUTPUT) expect(result.stderr).toContain(stray);
    },
  );

  test.each([
    { command: "bigint", message: "BigInt" },
    { command: "callable", message: "JSON cannot represent the value" },
  ])("writes the error document when the result cannot be serialised: $command", ({ command, message }) => {
    const result = demo([command, "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ error: { _tag: "TypeError", exitCode: 1, causes: [] } });
    expect(result.stderr).toContain(message);
  });

  test("keeps a spinner that a failing command left running off redirected stdout", () => {
    const result = demoWithStdoutFile(["spin", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe(
      jsonDocument({ error: { _tag: "Error", message: "network down", exitCode: 1, causes: [] } }),
    );
    expect(result.stderr).toContain("working");
  });

  test("passes only the declared options to the command under their camelCase names", () => {
    const result = demo(["echo", "--json", "--dry-run", "-v", "-i", "a"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ count: 1, dryRun: true, item: "a", verbose: true });
    expect(JSON.parse(demo(["echo", "-j"]).stdout)).toEqual({ count: 1 });
  });

  test("descends into a subcommand past a negated global flag", () => {
    expect(demo(["stone", "--no-json", "--no-help", "list"])).toMatchObject({ exitCode: 0, stdout: "0001\n" });
  });

  test.each([[["stone", "-j=true", "list"]], [["stone", "--json=true", "list"]]])(
    "descends into a subcommand past an inline JSON flag: %j",
    (argv) => {
      expect(demo(argv)).toMatchObject({ exitCode: 0, stdout: jsonDocument(["0001"]) });
    },
  );

  test("adds no colour to a result in JSON mode and leaves the command's own data alone", () => {
    const env = { FORCE_COLOR: "1" };

    expect(demo(["tinted"], env).stdout).toContain("\x1b[");
    expect(JSON.parse(demo(["tinted", "--json"], env).stdout)).toEqual({ raw: "\x1b[1mraw\x1b[0m", status: "ok" });
  });

  test("leaves stray output and the rendered result on stdout in text mode", () => {
    const result = demo(["greet", "Ada", "--loud"]);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toStartWith("stray log\n");
    expect(result.stdout).toEndWith("stray write\nHELLO, ADA\n");
  });

  test.each([
    {
      argv: ["fail", "--json"],
      error: { _tag: "Exit", message: "command failed", hint: "try again", exitCode: 1, causes: ["root cause"] },
    },
    {
      argv: ["fail", "--json", "--code", String(CUSTOM_EXIT_CODE), "--tag", "NotFound"],
      error: {
        _tag: "NotFound",
        message: "command failed",
        hint: "try again",
        exitCode: CUSTOM_EXIT_CODE,
        causes: ["root cause"],
      },
    },
    {
      argv: ["fail", "--json", "--code", String(OUT_OF_RANGE_EXIT_CODE)],
      error: { _tag: "Exit", message: "command failed", hint: "try again", exitCode: 1, causes: ["root cause"] },
    },
    {
      argv: ["crash", "--json"],
      error: { _tag: "AggregateError", message: "crashed", exitCode: 1, causes: ["first"] },
    },
    {
      argv: ["silent", "--json"],
      error: {
        _tag: "Error",
        message: "demo silent finished in JSON mode without calling ctx.output.result",
        exitCode: 1,
        causes: [],
      },
    },
  ])("writes one error document when a command fails without a result: $argv", ({ argv, error }) => {
    const result = demo(argv);

    expect(result.exitCode).toBe(error.exitCode);
    expect(result.stdout).toBe(jsonDocument({ error }));
    expect(result.stderr).toContain(error.message);
  });

  test("keeps the first result and adds no error document when the command fails afterwards", () => {
    const result = demo(["twice", "--json"]);

    expect(result).toMatchObject({ exitCode: 1, stdout: jsonDocument({ first: true }) });
    expect(result.stderr).toContain("ctx.output.result was called more than once");
  });

  test("moves writes that a command scheduled for after it finished off stdout", () => {
    const result = demo(["late", "--json"]);

    expect(result).toMatchObject({ exitCode: 0, stdout: jsonDocument({ scheduled: true }) });
    expect(result.stderr).toContain("late log\nlate write\n");
  });

  test("drains a large result through a pipe before exiting with the failure code", () => {
    const result = demo(["big", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toHaveLength(BIG_RESULT_ITEMS);
    expect(result.stderr).toContain("failed after the result");
  });

  test.each([
    { argv: ["exec", "bun", "--help", "--json", "-v"], command: ["bun", "--help", "--json", "-v"], json: false },
    { argv: ["exec", "bun", "--", "x"], command: ["bun", "--", "x"], json: false },
    { argv: ["exec", "-C", "dir", "bun", "-C", "x"], command: ["bun", "-C", "x"], cwd: "dir", json: false },
    { argv: ["exec", "--cwd=dir", "-", "--json"], command: ["-", "--json"], cwd: "dir", json: false },
    { argv: ["--json", "exec", "bun", "-h"], command: ["bun", "-h"], json: true },
    { argv: ["exec", "-j", "bun", "--json", "--json"], command: ["bun", "--json", "--json"], json: true },
    { argv: ["exec", "--json", "--", "bun", "-h"], command: ["bun", "-h"], json: true },
  ])(
    "passes everything from the first argument of a passthrough command on unchanged: $argv",
    ({ argv, ...expected }) => {
      const result = demo(argv);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe(expected.json ? jsonDocument(expected) : `${expected.command.join(" ")}\n`);
    },
  );

  test.each([
    { argv: ["exec", "--bogus", "bun"], message: "Unknown option: --bogus" },
    { argv: ["exec", "-C"], message: "--cwd needs a value" },
    { argv: ["exec", "-C", "dir"], message: "Missing required argument: <command...>" },
  ])("still validates the options before the first argument of a passthrough command: $argv", ({ argv, message }) => {
    const result = demo(argv);

    expect(result).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
    expect(result.stderr).toContain(message);
  });

  test("leaves arguments after the delimiter to the command", () => {
    expect(demo(["exec", "--", "bun", "--help", "--json"])).toMatchObject({
      exitCode: 0,
      stdout: "bun --help --json\n",
    });
    expect(demo(["exec", "--json", "--", "bun", "--help"]).stdout).toBe(
      jsonDocument({ command: ["bun", "--help"], json: true }),
    );
  });
});

describe("a reader that closes stdout early", () => {
  const CLOSE_AT_ONCE = "true";
  const READ_TEN_BYTES = "head -c 10 > /dev/null";

  test.each([[["--help", "--json"]], [["--help"]], [["plain"]], [["greet", "Ada"]], [["greet", "Ada", "--json"]]])(
    "ends the output quietly with exit 0 when the result was written as far as the reader wanted: %j",
    (argv) => {
      const result = demoIntoReader(argv, CLOSE_AT_ONCE);

      expect(result.exitCode).toBe(0);
      expect(result.stderr).not.toContain("EPIPE");
      if (!argv.includes("--json")) expect(result.stderr).toBe("");
    },
  );

  test.each([
    { argv: ["fail", "--json"], exitCode: 1, message: "command failed", reader: CLOSE_AT_ONCE },
    { argv: ["big", "--json"], exitCode: 1, message: "failed after the result", reader: READ_TEN_BYTES },
    { argv: ["code"], exitCode: RETURNED_EXIT_CODE, message: "", reader: CLOSE_AT_ONCE },
    { argv: ["flush"], exitCode: RETURNED_EXIT_CODE, message: "", reader: CLOSE_AT_ONCE },
  ])("keeps the command's exit code without a broken-pipe trace: $argv", ({ argv, exitCode, message, reader }) => {
    const result = demoIntoReader(argv, reader);

    expect(result.exitCode).toBe(exitCode);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toContain("EPIPE");
  });
});

describe("failures", () => {
  test.each([
    { argv: ["fail"], exitCode: 1, lines: ["command failed", "try again", "caused by: root cause"] },
    { argv: ["crash"], exitCode: 1, lines: ["crashed", "caused by: first", "first hint"] },
  ])("render on stderr and leave stdout empty: $argv", ({ argv, exitCode, lines }) => {
    const result = demo(argv);

    expect(result).toMatchObject({ exitCode, stdout: "" });
    for (const line of lines) expect(result.stderr).toContain(line);
  });

  test.each<{ argv: string[]; message: string }>([
    { argv: ["bogus"], message: "Unknown command: bogus" },
    { argv: ["stone", "bogus"], message: "Unknown command: bogus" },
    { argv: ["help", "stone", "bogus"], message: "Unknown command: bogus" },
    { argv: ["greet", "Ada", "--bogus"], message: "Unknown option: --bogus" },
    { argv: ["greet", "Ada", "--Loud"], message: "Unknown option: --Loud" },
    { argv: ["greet", "Ada", "--no-bogus"], message: "Unknown option: --no-bogus" },
    { argv: ["--Help", "greet", "Ada"], message: "Unknown option: --Help" },
    { argv: ["greet", "Ada", "--constructor"], message: "Unknown option: --constructor" },
    { argv: ["greet", "Ada", "--no-toString"], message: "Unknown option: --no-toString" },
    { argv: ["greet", "Ada", "--__proto__=1"], message: "Unknown option: --__proto__" },
    { argv: ["--valueOf", "x", "greet", "Ada"], message: "Unknown option: --valueOf" },
    { argv: ["greet", "--_=Ada"], message: "Unknown option: --_" },
    { argv: ["greet", "-_", "Ada"], message: "Unknown option: -_" },
    { argv: ["greet", "Ada", "--no-_"], message: "Unknown option: --no-_" },
    { argv: ["greet", "Ada", "-no-loud"], message: "Unknown option: -no-loud" },
    { argv: ["greet", "Ada", "---bell"], message: "Unknown option: ---bell" },
    { argv: ["echo", "-no-i"], message: "Unknown option: -no-i" },
    { argv: ["greet", "Ada", "--toString", "--toString"], message: "--toString can only be provided once" },
    { argv: ["greet", "Ada", "--no-loud=1"], message: "Unknown option: --no-loud" },
    { argv: ["echo", "--count=", "7"], message: 'Invalid number for --count: ""' },
    { argv: ["--no-help", "--", "greet", "Ada", "--bogus", "--json"], message: "Unknown option: --bogus" },
    { argv: ["greet", "Ada", "--loud", "--loud"], message: "--loud can only be provided once" },
    { argv: ["fail", "--code", "abc"], message: 'Invalid number for --code: "abc"' },
    { argv: ["greet"], message: "Missing required argument: <name>" },
    { argv: ["greet", "Ada", "Bob"], message: "Unexpected argument: Bob" },
    { argv: ["--loud", "greet", "Ada"], message: "Unknown option: --loud" },
    { argv: ["plain", "--json"], message: "demo plain does not support --json" },
    { argv: ["--interactive"], message: "Interactive mode requires a terminal" },
    { argv: ["ask"], message: "Cannot prompt for Proceed? without a terminal" },
    { argv: ["greet", "Ada", "--loud=maybe"], message: 'Invalid value for --loud: "maybe"' },
    { argv: ["greet", "Ada", "--salutation"], message: "--salutation needs a value" },
    { argv: ["echo", "-v", "-v"], message: "--verbose can only be provided once" },
    { argv: ["echo", "-i", "a", "-i", "b"], message: "--item can only be provided once" },
    { argv: ["--json", "echo", "--json"], message: "--json can only be provided once" },
    { argv: ["echo", "--count", "-5"], message: "--count needs a value" },
    { argv: ["-v", "greet", "Ada"], message: "--version cannot be combined with a command" },
    { argv: ["--interactive", "greet", "Ada"], message: "--interactive cannot be combined with a command" },
    { argv: ["-iv", "help"], message: "--interactive cannot be combined with a command" },
  ])("exit 2 for usage errors in text and JSON mode: $argv", ({ argv, message }) => {
    if (!argv.includes("--json")) {
      const text = demo(argv);
      expect(text).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
      expect(text.stderr).toContain(message);
    }

    const json = demo(argv.includes("--json") ? argv : [...argv, "--json"]);
    expect(json.exitCode).toBe(USAGE_EXIT_CODE);
    const error = JSON.parse(json.stdout).error;
    expect(error).toMatchObject({ _tag: "UsageError", exitCode: USAGE_EXIT_CODE });
    if (argv.includes("--json")) expect(error.message).toBe(message);
  });

  test("refuses operands of a group instead of printing its help as a success", () => {
    const result = demo(["stone", "--", "list"]);

    expect(result).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
    expect(result.stderr).toContain("Unexpected argument: list");
  });

  test("tolerates unknown options and surplus positionals when a command opts out of strict parsing", () => {
    expect(demo(["loose", "a", "b", "--what"])).toMatchObject({ exitCode: 0, stdout: "loose\n" });
  });

  test.each([
    { argv: ["code"], exitCode: RETURNED_EXIT_CODE },
    { argv: ["cancel"], exitCode: 0 },
  ])("exits with the code a command returns or 0 for Cancel: $argv", ({ argv, exitCode }) => {
    expect(demo(argv)).toMatchObject({ exitCode, stderr: "", stdout: "" });
  });

  test.each([
    { argv: ["code", "--value", String(OUT_OF_RANGE_EXIT_CODE)], value: OUT_OF_RANGE_EXIT_CODE },
    { argv: ["code", "--value=-1"], value: -1 },
    { argv: ["code", "--value", "1.5"], value: 1.5 },
  ])("fail with exit 1 when a command returns a value that is not an exit code: $argv", ({ argv, value }) => {
    const result = demo(argv);

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain(`demo code returned ${value}, which is not an exit code from 0 to 255`);
    expect(result.stderr).not.toContain("    at ");
  });

  test("escapes control characters from failure messages", () => {
    const result = demo(["fail", "--message", "\x1b[2Kforged\x07"]);

    expect(result.stderr).toContain("\\u001b[2Kforged\\u0007");
    expect(result.stderr).not.toContain("\x1b[2K");
  });

  test("renders a coloured hint without literal escape codes", () => {
    const { stderr } = demo(["fail"], { FORCE_COLOR: "1" });

    expect(stderr).toContain("try again");
    expect(stderr).not.toContain("\\u001b");
  });

  test.each([
    { colours: false, force: "0" },
    { colours: false, force: "false" },
    { colours: true, force: "1" },
  ])("honours FORCE_COLOR=$force on stderr", ({ colours, force }) => {
    expect(demo(["bogus"], { FORCE_COLOR: force }).stderr.includes("\x1b[")).toBe(colours);
  });
});

describe("help and self-description", () => {
  test("prints global help for a bare invocation, --help and help", () => {
    const bare = demo([]);

    expect(bare.exitCode).toBe(0);
    expect(demo(["--help"]).stdout).toBe(bare.stdout);
    expect(demo(["help"]).stdout).toBe(bare.stdout);
    for (const line of [
      "Demo v1.0.0",
      "  greet     Greet someone",
      "  -j, --json",
      "Exit codes:",
      "  2  usage error",
    ]) {
      expect(bare.stdout).toContain(line);
    }
  });

  test("prints command help with arguments, JSON support, examples and exit codes", () => {
    const result = demo(["greet", "--help"]);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toBe(`demo greet
Greet someone

Usage:
  demo greet <name> [options]

Arguments:
  name  Who to greet

Options:
  -l, --loud                Shout
      --salutation <value>  Greeting to use
  -j, --json                Write one JSON document to stdout

Examples:
  demo greet Ada
  demo greet Ada --json

Exit codes:
  0  success
  1  failure
  2  usage error
`);
  });

  test("shows options before the arguments of a passthrough command and stops looking for --help there", () => {
    const help = demo(["exec", "-C", "dir", "--help"]);

    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("Usage:\n  demo exec [options] [--] <command...>\n");
    expect(help.stdout).toContain("Options end at the first argument");
    expect(demo(["exec", "bun", "--help"]).stdout).toBe("bun --help\n");
    expect(help.stdout).toContain("(default: the current directory)");
    expect(JSON.parse(demo(["exec", "--help", "--json"]).stdout)).toMatchObject({
      options: [{ name: "cwd", displayDefault: "the current directory" }],
      passthrough: true,
    });
  });

  test.each([
    [["help", "stone", "delete"]],
    [["stone", "delete", "--help"]],
    [["--help", "stone", "delete"]],
    [["-h", "stone", "delete", "abc"]],
    [["--help", "stone", "delete", "abc", "--", "extra"]],
    [["--help", "--", "stone", "delete", "abc"]],
    [["stone", "-h=true", "delete"]],
  ])("resolves nested commands for help: %j", (argv) => {
    const result = demo(argv);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toStartWith(
      "demo stone delete\nDelete a stone\n\nUsage:\n  demo stone delete <id> [options]\n",
    );
  });

  test("prints a group's help when it is run without a subcommand", () => {
    const result = demo(["stone"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("  demo stone <command> [options]");
    expect(result.stdout).toContain("  delete  Delete a stone");
  });

  test("describes the whole CLI as JSON", () => {
    const result = demo(["--help", "--json"]);
    const description = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(0);
    expect(Object.keys(description)).toEqual(CLI_DOCUMENT_KEYS);
    expect(description).toMatchObject({
      name: "Demo",
      bin: "demo",
      version: "1.0.0",
      description: "A demo CLI",
      suggestions: [],
      exitCodes: { "0": "success", "1": "failure", "2": "usage error" },
      retired: [],
    });
    expect(description.options).toContainEqual({
      name: "json",
      flag: "--json",
      alias: "-j",
      type: "boolean",
      description: "Write one JSON document to stdout",
    });
    expect(description.commands[0]).toEqual(GREET_DESCRIPTION);
    expect(description.commands.at(-1).commands.map((command: { path: string }) => command.path)).toEqual([
      "demo stone list",
      "demo stone delete",
    ]);
  });

  test.each([[["greet", "--help", "--json"]], [["help", "greet", "--json"]]])(
    "describes one command as JSON: %j",
    (argv) => {
      expect(demo(argv).stdout).toBe(jsonDocument(GREET_DESCRIPTION));
    },
  );

  test("describes every command at every depth with its tier, internal ones included", () => {
    const description = JSON.parse(guided(["--help", "--json"]).stdout);
    const tiers = Object.fromEntries(flatten(description.commands).map((command) => [command.path, command.tier]));

    expect(tiers).toEqual(GUIDED_TIERS);
  });

  test("lists the retired commands with the bin in their path and their own hint when they set one", () => {
    const description = JSON.parse(guided(["--help", "--json"]).stdout);

    expect(description.retired).toEqual([
      { path: "guided create", replacement: "guided start --create" },
      { path: "guided stone list", replacement: "guided stone" },
      { path: "guided service", replacement: "guided status" },
      { path: "guided service print", replacement: "guided config" },
      { path: "guided migrate", replacement: "guided start", hint: MIGRATE_HINT },
    ]);
  });

  test.each([[["help", "--json"]], [["help", "--all", "--json"]], [["--json"]]])(
    "writes the same CLI document for %j as for --help --json",
    (argv) => {
      const env = { GUIDED_SUGGEST: "ok" };

      expect(guided(argv, env).stdout).toBe(guided(["--help", "--json"], env).stdout);
    },
  );

  test.each([[["stone", "--help", "--json"]], [["help", "stone", "merge", "--json"]]])(
    "gives a command document its tier but neither suggestions nor retired commands: %j",
    (argv) => {
      const description = JSON.parse(guided(argv, { GUIDED_SUGGEST: "ok" }).stdout);

      expect(description.tier).toBe("primary");
      expect(description).not.toHaveProperty("suggestions");
      expect(description).not.toHaveProperty("retired");
    },
  );

  test("prints the version as text and JSON", () => {
    expect(demo(["--version"]).stdout).toBe("Demo 1.0.0\n");
    expect(demo(["--version", "--json"]).stdout).toBe(jsonDocument({ name: "Demo", bin: "demo", version: "1.0.0" }));
  });

  test("keeps descriptions and defaults high contrast when colours are forced", () => {
    const output = demo(["fail", "--help"], { FORCE_COLOR: "1" }).stdout;

    expect(output).not.toContain("\x1b[97mExit code");
    expect(output).toContain("(default: \x1b[1m1\x1b[0m)");
  });

  test("falls back to the basic colour codes on a terminal that Bun cannot colour", async () => {
    const cli = demoInTerminal(["--help"], { term: "dumb" });

    await cli.waitFor("Run demo <command> --help");
    const raw = cli.raw();

    for (const code of ["\x1b[1m", "\x1b[2m", "\x1b[32m", "\x1b[33m", "\x1b[35m", "\x1b[36m"]) {
      expect(raw).toContain(code);
    }
    expect(raw).not.toContain("\x1b[38;");
    expect(await cli.exited()).toBe(0);
  });
});

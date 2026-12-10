import { describe, expect, test } from "bun:test";
import { type CommandTier, createCommandFactory } from "../index";
import { demo, guided, tiers } from "./helpers/demo";

const USAGE_EXIT_CODE = 2;
const SUGGEST_OK = { GUIDED_SUGGEST: "ok" };

const GUIDED_HELP = `Guided v2.0.0
A guided demo CLI

Suggested:
  guided start --create  No runner is configured here
  guided status          Two runners are registered

Usage:
  guided [command] [options]

Commands:
  start   Start runners
  status  Show runners
  stone   List or show stones

More commands:
  config  Manage the configuration
  doctor  Check the setup

Options:
  -h, --help         Show help
  -i, --interactive  Open interactive mode
  -v, --version      Show version
  -j, --json         Write one JSON document to stdout

Exit codes:
  0  success
  1  failure
  2  usage error

Run guided <command> --help for command details.
Run guided help --all to also list 1 internal command.
`;

const GUIDED_COMMANDS_WITH_INTERNAL = `Commands:
  start      Start runners
  status     Show runners
  stone      List or show stones

More commands:
  config     Manage the configuration
  doctor     Check the setup

Internal commands:
  supervise  Supervise runners
`;

const STONE_HELP = `guided stone
List or show stones

Usage:
  guided stone <command> [options]
  guided stone [id] [options]

Commands:
  merge   Merge stones

More commands:
  delete  Delete a stone

Arguments:
  id  Stone ID (optional)

Options:
  -j, --json  Write one JSON document to stdout

Exit codes:
  0  success
  1  failure
  2  usage error

Run guided help --all stone to also list 1 internal command.
`;

const DEMO_COMMANDS = [
  ["greet", "Greet someone"],
  ["fail", "Fail with Exit"],
  ["crash", "Throw an unexpected error"],
  ["twice", "Emit two results"],
  ["big", "Emit a large result, then fail"],
  ["bigint", "Emit a result JSON cannot represent"],
  ["callable", "Emit a function as the result"],
  ["detached", "Fail outside the command's own promise"],
  ["settle", "Finish in the tick in which something else fails"],
  ["overrun", "Keep working after something else fails"],
  ["chatter", "Write progress for a while"],
  ["hangup", "Close stdout, then fail"],
  ["work", "Show progress, then finish"],
  ["spin", "Fail while a spinner is running"],
  ["silent", "Emit nothing"],
  ["code", "Return an exit code"],
  ["late", "Emit a result and write again after finishing"],
  ["tinted", "Emit a coloured result"],
  ["flush", "Wait for stdout writes, then return an exit code"],
  ["cancel", "Throw Cancel"],
  ["ask", "Ask a question"],
  ["wizard", "Prompt only when interactive"],
  ["plain", "Print text only"],
  ["exec", "Run a child command"],
  ["echo", "Echo the parsed options"],
  ["loose", "Accept anything"],
  ["notes", "Open the notes editor"],
  ["stone", "Manage stones"],
];
const DEMO_NAME_WIDTH = 10;

const DEMO_HELP = `Demo v1.0.0
A demo CLI

Usage:
  demo [command] [options]

Commands:
${DEMO_COMMANDS.map(([name = "", description]) => `  ${name.padEnd(DEMO_NAME_WIDTH)}${description}`).join("\n")}

Options:
  -h, --help         Show help
  -i, --interactive  Open interactive mode
  -v, --version      Show version
  -j, --json         Write one JSON document to stdout

Exit codes:
  0  success
  1  failure
  2  usage error

Run demo <command> --help for command details.
`;

describe("tiered global help", () => {
  test("prints the suggestions, the primary and advanced commands and counts the hidden internal ones", () => {
    expect(guided([], SUGGEST_OK)).toMatchObject({ exitCode: 0, stderr: "", stdout: GUIDED_HELP });
  });

  test.each([[["--help"]], [["-h"]], [["help"]]])("prints the same help for %j as for a bare call", (argv) => {
    expect(guided(argv, SUGGEST_OK)).toMatchObject({ exitCode: 0, stdout: GUIDED_HELP });
    expect(guided(argv).stdout).toBe(guided([]).stdout);
  });

  test("lists internal commands under help --all, widens every command section alike and drops the count", () => {
    const result = guided(["help", "--all"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(GUIDED_COMMANDS_WITH_INTERNAL);
    expect(result.stdout).not.toContain("help --all to also list");
    expect(result.stdout).toEndWith("Run guided <command> --help for command details.\n");
  });

  test("leaves out the Suggested section when there are no suggestions", () => {
    const { stdout } = guided([]);

    expect(stdout).not.toContain("Suggested:");
    expect(stdout).toStartWith("Guided v2.0.0\nA guided demo CLI\n\nUsage:\n");
  });

  test("counts several hidden internal commands in the plural", () => {
    const { exitCode, stdout } = tiers([]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("Commands:\n  pull  Pull changes\n\nOptions:");
    expect(stdout).toEndWith("Run tiers help --all to also list 2 internal commands.\n");
  });

  test("prints the help of a CLI without tiers or a hook exactly as before", () => {
    expect(demo([])).toMatchObject({ exitCode: 0, stdout: DEMO_HELP });
  });

  test("accepts only --all, --help and --json after help", () => {
    const result = guided(["help", "--every"]);

    expect(result).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
    expect(result.stderr).toContain("Unknown option: --every");
  });
});

describe("tiered command help", () => {
  test.each([[["stone", "--help"]], [["help", "stone"]], [["-h", "stone"]]])(
    "lists a group's subcommands by tier with the same rules: %j",
    (argv) => {
      expect(guided(argv)).toMatchObject({ exitCode: 0, stdout: STONE_HELP });
    },
  );

  test("lists a group's internal subcommands under help --all", () => {
    const { stdout } = guided(["help", "--all", "stone"]);

    expect(stdout).toContain(
      "Commands:\n  merge   Merge stones\n\nMore commands:\n  delete  Delete a stone\n\nInternal commands:\n  repair  Repair the stone index\n",
    );
    expect(stdout).not.toContain("to also list");
  });

  test("routes to commands of every tier by name", () => {
    expect(guided(["supervise"]).stdout).toBe("ran guided supervise\n");
    expect(guided(["stone", "repair"]).stdout).toBe("ran guided stone repair\n");
    expect(guided(["doctor"]).stdout).toBe("ran guided doctor\n");
  });
});

describe("command tiers", () => {
  const defineCommand = createCommandFactory();
  const run = async () => {};

  test.each<CommandTier>(["primary", "advanced", "internal"])("accepts the tier %s", (tier) => {
    expect(defineCommand({ description: "Tiered", name: "tiered", run, tier }).tier).toBe(tier);
  });

  test("defaults to the primary tier", () => {
    expect(defineCommand({ description: "Plain", name: "plain", run }).tier).toBe("primary");
  });

  test.each(["secret", "", "Primary"])("rejects the tier %j when the command is defined", (tier) => {
    const untyped = tier as CommandTier;

    expect(() => defineCommand({ description: "Broken", name: "broken", run, tier: untyped })).toThrow(
      `Command "broken" has the tier "${tier}"`,
    );
  });
});

describe("help forms agree", () => {
  test.each([
    { help: ["help", "greet", "Ada"], other: ["-h", "greet", "Ada"] },
    { help: ["help", "stone", "delete", "abc"], other: ["stone", "delete", "--help"] },
    { help: ["help", "stone", "delete", "abc", "def"], other: ["stone", "delete", "abc", "--help"] },
    { help: ["help", "stone", "--", "delete"], other: ["-h", "stone", "--", "delete"] },
  ])("prints the same help for $help as for $other", ({ help, other }) => {
    const expected = demo(other);

    expect(expected.exitCode).toBe(0);
    expect(demo(help)).toMatchObject({ exitCode: 0, stdout: expected.stdout });
  });

  test("still refuses an unknown subcommand of a group after help", () => {
    const result = demo(["help", "stone", "bogus"]);

    expect(result).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
    expect(result.stderr).toContain("Unknown command: bogus");
  });
});

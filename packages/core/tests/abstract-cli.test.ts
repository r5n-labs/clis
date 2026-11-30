import { describe, expect, test } from "bun:test";

const ABSTRACT_CLI_PATH = `${import.meta.dir}/../src/abstract-cli.ts`;
const COMMAND_PATH = `${import.meta.dir}/../src/command/index.ts`;
const CONFIG_MANAGER_PATH = `${import.meta.dir}/../src/config-manager.ts`;
const EXIT_PATH = `${import.meta.dir}/../src/exit.ts`;
const CUSTOM_EXIT_CODE = 7;
const CLI_TIMEOUT_MS = 2_000;
const RAN_MARKER = "child ran";

type CliResult = { exitCode: number; output: string };

function runFailingCli(exitCode?: number, argv: string[] = ["fail"]): CliResult {
  const exitArguments = exitCode === undefined ? '"command failed"' : `"command failed", undefined, ${exitCode}`;
  const source = `
    import { AbstractCLI } from ${JSON.stringify(ABSTRACT_CLI_PATH)};
    import { AbstractCommand } from ${JSON.stringify(COMMAND_PATH)};
    import type { ConfigManager } from ${JSON.stringify(CONFIG_MANAGER_PATH)};
    import { Exit } from ${JSON.stringify(EXIT_PATH)};

    class FailingCommand extends AbstractCommand {
      name = "fail";
      description = "Fail the command";

      async execute(): Promise<void> {
        throw new Exit(${exitArguments});
      }
    }

    class TestCLI extends AbstractCLI {
      init(): void {
        this.registerCommands([new FailingCommand()]);
      }
    }

    const cli = new TestCLI({} as ConfigManager<object>, { bin: "test-cli", name: "Test CLI" });
    await cli.run(${JSON.stringify(argv)});
  `;
  const result = Bun.spawnSync({
    cmd: [process.execPath, "--eval", source],
    stderr: "pipe",
    stdout: "pipe",
    timeout: CLI_TIMEOUT_MS,
  });
  const decoder = new TextDecoder();

  return { exitCode: result.exitCode, output: `${decoder.decode(result.stdout)}${decoder.decode(result.stderr)}` };
}

function runNestedCli(argv: readonly string[]): CliResult {
  const source = `
    import { AbstractCLI } from ${JSON.stringify(ABSTRACT_CLI_PATH)};
    import { AbstractCommand, positionals } from ${JSON.stringify(COMMAND_PATH)};
    import type { ConfigManager } from ${JSON.stringify(CONFIG_MANAGER_PATH)};

    class ChildCommand extends AbstractCommand {
      name = "child";
      description = "Run the child";
      positionals = positionals({ target: { description: "Target" }, rest: { description: "Rest", variadic: true } });

      async execute(): Promise<void> {
        console.log("${RAN_MARKER}");
      }
    }

    class ParentCommand extends AbstractCommand {
      name = "parent";
      description = "Group the child";

      init(): void {
        this.registerSubcommands([new ChildCommand()]);
      }
    }

    class TestCLI extends AbstractCLI {
      init(): void {
        this.registerCommands([new ParentCommand()]);
      }
    }

    const cli = new TestCLI({} as ConfigManager<object>, { bin: "test-cli", name: "Test CLI" });
    await cli.run(${JSON.stringify(argv)});
  `;
  const result = Bun.spawnSync({
    cmd: [process.execPath, "--eval", source],
    stderr: "pipe",
    stdout: "pipe",
    timeout: CLI_TIMEOUT_MS,
  });
  const decoder = new TextDecoder();

  return { exitCode: result.exitCode, output: `${decoder.decode(result.stdout)}${decoder.decode(result.stderr)}` };
}

describe("AbstractCLI", () => {
  test.each([
    { argv: ["--help", "parent", "child"] },
    { argv: ["-h", "parent", "child", "target"] },
    { argv: ["--help", "parent", "child", "target", "--", "extra"] },
    { argv: ["--help", "--", "parent", "child", "target"] },
  ])("prints the subcommand's help for $argv instead of running it", ({ argv }) => {
    const result = runNestedCli(argv);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("test-cli parent child [target] [rest...]");
    expect(result.output).not.toContain(RAN_MARKER);
  });

  test("runs the subcommand when the help flag follows the delimiter", () => {
    const result = runNestedCli(["parent", "child", "target", "--", "--help"]);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(RAN_MARKER);
  });

  test("rejects --interactive without a terminal with a clear error", () => {
    const result = runFailingCli(undefined, ["--interactive"]);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("Interactive mode requires a terminal");
    expect(result.output).not.toContain("What would you like to do?");
  });

  test("exits with status 1 when a direct command throws Exit", () => {
    const result = runFailingCli();

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("command failed");
  });

  test("uses the explicit status from Exit", () => {
    const result = runFailingCli(CUSTOM_EXIT_CODE);

    expect(result.exitCode).toBe(CUSTOM_EXIT_CODE);
    expect(result.output).toContain("command failed");
  });
});

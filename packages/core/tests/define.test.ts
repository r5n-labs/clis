import { describe, expect, expectTypeOf, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type ArgDefinition,
  args,
  type CliDefinition,
  type Command,
  type CommandContext,
  ConfigManager,
  createCommandFactory,
  defineCli,
  type InferArgs,
  type PositionalDefinition,
} from "../index";

const RETURNED_EXIT_CODE = 4;
const QUICK_MS = 5;
const SLOW_MS = 50;

const defineCommand = createCommandFactory();
const run = async () => {};
const leaf = defineCommand({ description: "Leaf", name: "leaf", run });

function config() {
  return new ConfigManager("/nonexistent/r5n-core-define/config.json", {});
}

describe("command definitions", () => {
  test.each<{
    case: string;
    args?: Record<string, ArgDefinition>;
    positionals?: Record<string, PositionalDefinition>;
    name?: string;
    subcommands?: Command[];
    error: string;
  }>([
    { args: { json: { type: "boolean" } }, case: "an option named json", error: 'cannot define the option "json"' },
    { args: { help: { type: "string" } }, case: "an option named help", error: 'cannot define the option "help"' },
    { args: { jobs: { alias: "j", type: "number" } }, case: "the alias -j", error: "alias -j" },
    { args: { home: { alias: "h", type: "string" } }, case: "the alias -h", error: "alias -h" },
    {
      args: { dryRun: { alias: "d", type: "boolean" }, debug: { alias: "d", type: "boolean" } },
      case: "a repeated alias",
      error: "alias -d more than once",
    },
    {
      args: { n: { type: "number" }, name: { alias: "n", type: "string" } },
      case: "an alias that is another option's name",
      error: "alias -n, which is also an option's name",
    },
    { args: { name: { alias: "nm", type: "string" } }, case: "an alias longer than one letter", error: 'alias "nm"' },
    {
      args: { "dry-run": { type: "boolean" }, dryRun: { type: "boolean" } },
      case: "two spellings of one option",
      error: "more than one option named --dry-run",
    },
    {
      case: "a variadic positional that is not last",
      error: 'variadic positional "files" before other positionals',
      positionals: { files: { variadic: true }, target: {} },
    },
    { case: "duplicate subcommands", error: 'more than one command named "leaf"', subcommands: [leaf, leaf] },
    { case: "a name that is not a lower-case word", error: "lower-case word", name: "Leaf Command" },
  ])("reject $case", ({ args, positionals, name = "broken", subcommands, error }) => {
    expect(() => defineCommand({ args, description: "Broken", name, positionals, run, subcommands })).toThrow(error);
  });

  test("types options without a default as optional and defaulted options as present", () => {
    const definitions = args({
      count: { default: 1, type: "number" },
      dryRun: { type: "boolean" },
      name: { type: "string" },
    });

    expectTypeOf<InferArgs<typeof definitions>>().toEqualTypeOf<{
      readonly count: number;
      readonly dryRun?: boolean;
      readonly name?: string;
    }>();
    expectTypeOf<CommandContext<object, typeof definitions>["args"]>().toEqualTypeOf<InferArgs<typeof definitions>>();
  });

  test.each<{
    case: string;
    positionals: Record<string, PositionalDefinition>;
    run?: typeof run;
    subcommands?: Command[];
  }>([
    { case: "no positionals", positionals: {}, run },
    { case: "a last positional that is not variadic", positionals: { target: {} }, run },
    { case: "no run", positionals: { command: { variadic: true } }, run: undefined, subcommands: [leaf] },
  ])("rejects passthrough with $case", ({ positionals, run, subcommands }) => {
    expect(() =>
      defineCommand({ description: "Broken", name: "broken", passthrough: true, positionals, run, subcommands }),
    ).toThrow("passthrough, which needs run and a variadic last positional");
  });

  test("rejects a command without run or subcommands", () => {
    expect(() => defineCommand({ description: "Empty", name: "empty" })).toThrow("needs run or subcommands");
  });

  test.each([
    { commands: [leaf, leaf], error: 'more than one command named "leaf"' },
    { commands: [defineCommand({ description: "Shadow", name: "help", run })], error: 'command named "help"' },
  ])("rejects CLI command lists that collide: $error", ({ commands, error }) => {
    expect(() => defineCli({ commands, config: config(), name: "test" })).toThrow(error);
  });
});

describe("cli state", () => {
  test("opens a per-CLI state file under the home directory for a CLI that declares none", async () => {
    const paths: string[] = [];
    const read = defineCommand({
      description: "Read",
      name: "read",
      run: async (ctx) => void paths.push(ctx.config.path),
    });

    await defineCli({ bin: "probe", commands: [read], name: "Probe" }).run(["read"]);

    expect(paths).toEqual([join(homedir(), ".probe", "cli-state.json")]);
    expectTypeOf<{ commands: []; name: string }>().toExtend<CliDefinition<Record<string, never>>>();
    expectTypeOf<CliDefinition<{ value: string }>>().toExtend<{ config: ConfigManager<{ value: string }> }>();
  });
});

describe("cli.run", () => {
  test("resolves to the exit code without exiting the process", async () => {
    const cli = defineCli({
      commands: [defineCommand({ description: "Return a code", name: "code", run: async () => RETURNED_EXIT_CODE })],
      config: config(),
      name: "test",
    });

    expect(await cli.run(["code"])).toBe(RETURNED_EXIT_CODE);
  });

  test("gives every overlapping JSON run stdout and restores it after the last one", async () => {
    const written: string[] = [];
    const originalWrite = process.stdout.write;
    const originalError = process.stderr.write;
    const capture = ((chunk: string) => {
      written.push(chunk);
      return true;
    }) as typeof process.stdout.write;
    const emit = (name: string, pauseMs: number) =>
      defineCommand({
        description: "Emit a result",
        json: true,
        name,
        run: async (ctx) => {
          await Bun.sleep(pauseMs);
          process.stdout.write("stray\n");
          ctx.output.result(name);
        },
      });
    const cli = defineCli({
      commands: [emit("quick", QUICK_MS), emit("slow", SLOW_MS)],
      config: config(),
      name: "test",
    });

    process.stdout.write = capture;
    process.stderr.write = () => true;
    try {
      expect(await Promise.all([cli.run(["quick", "--json"]), cli.run(["slow", "--json"])])).toEqual([0, 0]);
      expect(process.stdout.write).toBe(capture);
    } finally {
      process.stdout.write = originalWrite;
      process.stderr.write = originalError;
    }
    expect(written).toEqual(['"quick"\n', '"slow"\n']);
  });

  test("restores console and stdout after a JSON command", async () => {
    const written: string[] = [];
    const originalWrite = process.stdout.write;
    const originalLog = console.log;
    const capture = ((chunk: string) => {
      written.push(chunk);
      return true;
    }) as typeof process.stdout.write;
    const emit = defineCommand({
      description: "Emit a result",
      json: true,
      name: "emit",
      run: async (ctx) => ctx.output.result({ ok: true }),
    });
    const cli = defineCli({ commands: [emit], config: config(), name: "test" });

    process.stdout.write = capture;
    try {
      expect(await cli.run(["emit", "--json"])).toBe(0);
      expect(process.stdout.write).toBe(capture);
      expect(console.log).toBe(originalLog);
    } finally {
      process.stdout.write = originalWrite;
    }
    expect(written).toEqual(['{\n  "ok": true\n}\n']);
  });
});

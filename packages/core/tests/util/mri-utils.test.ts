import { describe, expect, test } from "bun:test";
import type { ArgDefinition } from "../../src/command/args";
import type { PositionalDefinition } from "../../src/command/positionals";
import { Exit, UsageError } from "../../src/exit";
import { mapPositionals, parseCommandArgs, parseGlobalArgs, validatePositionals } from "../../src/util/mri-utils";

describe("parseCommandArgs", () => {
  test.each([
    { argv: [], expected: { count: 10, dryRun: false } },
    {
      argv: ["-o", "build", "-d", "-c", "42", "--already-kebab", "plain"],
      expected: { count: 42, dryRun: true, outputDir: "build", "already-kebab": "plain" },
    },
    { argv: ["--output-dir=build", "--dry-run"], expected: { count: 10, dryRun: true, outputDir: "build" } },
    { argv: ["--outputDir=build", "--dryRun=false"], expected: { count: 10, dryRun: false, outputDir: "build" } },
  ])("parses typed values, aliases and defaults: %j", ({ argv, expected }) => {
    const definitions: Record<string, ArgDefinition> = {
      "already-kebab": { type: "string" },
      count: { alias: "c", default: 10, type: "number" },
      dryRun: { alias: "d", default: false, type: "boolean" },
      outputDir: { alias: "o", type: "string" },
    };
    expect(parseCommandArgs([...argv], definitions).args).toMatchObject(expected);
  });

  test("leaves an unprovided numeric option without a default absent", () => {
    expect(parseCommandArgs([], { count: { type: "number" } }).args.count).toBeUndefined();
  });
});

describe("declared no-* boolean aliases", () => {
  const defs: Record<string, ArgDefinition> = {
    noCommit: { default: false, type: "boolean" },
    npm: { default: true, type: "boolean" },
  };

  test("sets a declared noCommit option through its advertised --no-commit alias", () => {
    const result = parseCommandArgs(["--no-commit"], defs);
    expect(result.args.noCommit).toBe(true);
    expect(result.args.commit).toBeUndefined();
  });

  test("still negates ordinary boolean options", () => {
    expect(parseCommandArgs(["--no-npm"], defs).args.npm).toBe(false);
  });

  test("keeps no-* child options unchanged after the delimiter", () => {
    const result = parseCommandArgs(["--", "--no-commit"], defs);
    expect(result.args.noCommit).toBe(false);
    expect(result.rawPositionals).toEqual(["--no-commit"]);
  });
});

describe("argument validation", () => {
  test.each([
    { argv: ["--no-npm", "--no-npm"] },
    { argv: ["--npm", "--no-npm"] },
    { argv: ["--no-npm", "--npm"] },
    { argv: ["--npm", "-n"] },
    { argv: ["-n", "--npm"] },
    { argv: ["-n", "--no-npm"] },
    { argv: ["--no-n", "--npm=false"] },
    { argv: ["-nn"] },
    { argv: ["-=n", "-n"] },
    { argv: ["-=nn"] },
  ])("rejects repeated positive, negative and aliased options: %j", ({ argv }) => {
    const defs: Record<string, ArgDefinition> = { npm: { alias: "n", default: true, type: "boolean" } };
    expect(() => parseCommandArgs([...argv], defs)).toThrow(Exit);
    expect(() => parseCommandArgs([...argv], defs)).toThrow("--npm can only be provided once");
  });

  test("rejects a repeated camelCase option across its automatic alias", () => {
    const defs: Record<string, ArgDefinition> = { dryRun: { default: false, type: "boolean" } };
    expect(() => parseCommandArgs(["--dry-run", "--dryRun"], defs)).toThrow("--dry-run can only be provided once");
  });

  test("keeps inline values, defaults and child flags outside occurrence validation", () => {
    const defs: Record<string, ArgDefinition> = {
      npm: { alias: "n", default: true, type: "boolean" },
      output: { type: "string" },
    };
    const parsed = parseCommandArgs(["--output=--npm", "--npm=false", "--", "--npm", "-n"], defs);
    expect(parsed.args).toMatchObject({ npm: false, output: "--npm" });
    expect(parsed.rawPositionals).toEqual(["--npm", "-n"]);
  });

  test.each([
    { argv: ["--retention-days="] },
    { argv: ["--retention-days", "   "] },
    { argv: ["--retention-days", "Infinity"] },
    { argv: ["--retention-days=-Infinity"] },
    { argv: ["--retention-days", "1e999"] },
    { argv: ["--retention-days", "abc"] },
    { argv: ["--no-retention-days"] },
  ])("rejects malformed numeric flags without falling back to zero: %j", ({ argv }) => {
    const defs: Record<string, ArgDefinition> = { retentionDays: { alias: "d", default: 30, type: "number" } };
    expect(() => parseCommandArgs([...argv], defs)).toThrow(Exit);
    expect(() => parseCommandArgs([...argv], defs)).toThrow("Invalid number for --retention-days");
  });

  test.each([[["--retention-days"]], [["--retention-days", "-1"]], [["-d"]], [["-dy", "5"]]])(
    "require a value instead of reporting one the user never typed: %j",
    (argv) => {
      const defs: Record<string, ArgDefinition> = {
        retentionDays: { alias: "d", default: 30, type: "number" },
        yes: { alias: "y", type: "boolean" },
      };
      expect(() => parseCommandArgs([...argv], defs)).toThrow(UsageError);
      expect(() => parseCommandArgs([...argv], defs)).toThrow("--retention-days needs a value");
    },
  );

  test.each([
    { argv: [], expected: 30 },
    { argv: ["--retention-days=0"], expected: 0 },
    { argv: ["--retention-days=-1"], expected: -1 },
    { argv: ["-d", "2.5"], expected: 2.5 },
  ])("preserves finite numeric values and defaults: %j", ({ argv, expected }) => {
    const defs: Record<string, ArgDefinition> = { retentionDays: { alias: "d", default: 30, type: "number" } };
    expect(parseCommandArgs([...argv], defs).args.retentionDays).toBe(expected);
  });

  test("undefined short flag keeps a single dash", () => {
    const defs: Record<string, ArgDefinition> = { json: { alias: "j", type: "boolean" } };

    expect(() => parseCommandArgs(["-x", "-x"], defs)).toThrow("-x can only be provided once");
  });
});

describe("boolean flags", () => {
  const defs: Record<string, ArgDefinition> = { extra: { type: "boolean" }, yes: { alias: "y", type: "boolean" } };

  test.each<{ argv: string[]; positionals: string[] }>([
    { argv: ["--yes", "0042"], positionals: ["0042"] },
    { argv: ["--yes", "false"], positionals: ["false"] },
    { argv: ["-y", "2024"], positionals: ["2024"] },
    { argv: ["--extra", "-y", "1e3"], positionals: ["1e3"] },
  ])("never consume the next token as their value: $argv", ({ argv, positionals }) => {
    const result = parseCommandArgs([...argv], defs);

    expect(result.rawPositionals).toEqual(positionals);
    expect(result.args.yes).toBe(true);
  });

  test.each(["--yes=no", "--yes=0", "-y=1"])("reject inline values other than true or false: %s", (token) => {
    expect(() => parseCommandArgs([token], defs)).toThrow(UsageError);
    expect(() => parseCommandArgs([token], defs)).toThrow("Invalid value for --yes");
  });
});

test("keeps a lone dash and the operand after it", () => {
  expect(parseCommandArgs(["-", "Ada", "-"], {}).rawPositionals).toEqual(["-", "Ada", "-"]);
});

describe("string options", () => {
  const defs: Record<string, ArgDefinition> = {
    tag: { alias: "t", default: "latest", type: "string" },
    yes: { alias: "y", type: "boolean" },
  };

  test.each([[["--tag"]], [["--tag", "--yes"]], [["--tag="]], [["-t"]], [["-ty", "next"]], [["--no-tag"]]])(
    "require a value: %j",
    (argv) => {
      expect(() => parseCommandArgs([...argv], defs)).toThrow(UsageError);
      expect(() => parseCommandArgs([...argv], defs)).toThrow("--tag needs a value");
    },
  );

  test.each([
    { argv: ["--tag", ""], expected: "" },
    { argv: ["--tag=-next"], expected: "-next" },
    { argv: ["-t", "next"], expected: "next" },
    { argv: [], expected: "latest" },
  ])("keep explicit values and defaults: $argv", ({ argv, expected }) => {
    expect(parseCommandArgs([...argv], defs).args.tag).toBe(expected);
  });

  test.each([[["--tag", "-"]], [["-t", "-"]], [["-yt", "-"]]])("take a lone dash as the next value: %j", (argv) => {
    const result = parseCommandArgs([...argv], defs);

    expect(result.args.tag).toBe("-");
    expect(result.rawPositionals).toEqual([]);
  });

  test("leave a lone dash after the value as a positional", () => {
    const result = parseCommandArgs(["--tag", "-", "-"], defs);

    expect(result.args.tag).toBe("-");
    expect(result.rawPositionals).toEqual(["-"]);
  });

  test.each([[["--tag", "-y"]], [["--tag", "--"]], [["-t", "-1"]], [["-t", "--yes"]]])(
    "still require a value before any other token that starts with a dash: %j",
    (argv) => {
      expect(() => parseCommandArgs([...argv], defs)).toThrow("--tag needs a value");
    },
  );

  test.each([[["--retention-days", "-"]], [["-d", "-"]]])(
    "leave number options needing a value before a lone dash: %j",
    (argv) => {
      const numeric: Record<string, ArgDefinition> = { retentionDays: { alias: "d", type: "number" } };

      expect(() => parseCommandArgs([...argv], numeric)).toThrow(UsageError);
      expect(() => parseCommandArgs([...argv], numeric)).toThrow("--retention-days needs a value");
    },
  );

  test("keep values given through the alias of a camelCase option as strings", () => {
    const camel: Record<string, ArgDefinition> = { outputDir: { alias: "o", type: "string" } };

    expect(parseCommandArgs(["-o", "0042"], camel).args.outputDir).toBe("0042");
  });
});

describe("parseGlobalArgs", () => {
  const globals: Record<string, ArgDefinition> = { help: { alias: "h", type: "boolean" } };

  test.each([
    { argv: ["--help", "-h"] },
    { argv: ["-h", "--no-help"] },
    { argv: ["--no-help", "--no-help"] },
    { argv: ["-hh"] },
    { argv: ["check", "-=hh"] },
  ])("rejects repeated global spellings: %j", ({ argv }) => {
    expect(() => parseGlobalArgs([...argv], globals)).toThrow(Exit);
    expect(() => parseGlobalArgs([...argv], globals)).toThrow("--help can only be provided once");
  });

  test("matches only command-level globals after the command name", () => {
    const allGlobals: Record<string, ArgDefinition> = { ...globals, version: { alias: "v", type: "boolean" } };

    expect(parseGlobalArgs(["check", "-v", "-v"], allGlobals, globals)).toMatchObject({
      command: "check",
      flags: {},
      restArgs: ["-v", "-v"],
    });
    expect(() => parseGlobalArgs(["-v", "-v", "check"], allGlobals, globals)).toThrow(
      "--version can only be provided once",
    );
    expect(() => parseGlobalArgs(["--help", "check", "-h"], allGlobals, globals)).toThrow(
      "--help can only be provided once",
    );
  });

  test("repeated command flags are left to the command parse", () => {
    const result = parseGlobalArgs(["check", "-j", "-j"], globals);

    expect(result).toMatchObject({ command: "check", restArgs: ["-j", "-j"] });
  });

  test.each([{ argv: ["--dry-run", "cleanup"] }, { argv: ["--profile", "app", "run", "child"] }])(
    "rejects command options placed before the command: %j",
    ({ argv }) => {
      expect(() => parseGlobalArgs([...argv], globals)).toThrow(Exit);
      expect(() => parseGlobalArgs([...argv], globals)).toThrow("Unknown option:");
    },
  );

  test("keeps recognised globals before the command and leaves command flags intact", () => {
    expect(parseGlobalArgs(["-h", "check", "--json"], globals)).toMatchObject({
      command: "check",
      flags: { h: true, help: true },
      restArgs: ["--json"],
    });
  });
});

describe("mapPositionals", () => {
  test("maps multiple positionals by index", () => {
    const defs: Record<string, PositionalDefinition> = { dest: { required: true }, source: { required: true } };

    expect(mapPositionals(["a.txt", "b.txt"], defs)).toMatchObject({ dest: "a.txt", source: "b.txt" });
  });

  test("variadic positional captures rest as array", () => {
    const defs: Record<string, PositionalDefinition> = { first: { required: true }, rest: { variadic: true } };

    expect(mapPositionals(["a", "b", "c", "d"], defs)).toMatchObject({ first: "a", rest: ["b", "c", "d"] });
  });

  test("missing positional returns undefined", () => {
    const defs: Record<string, PositionalDefinition> = { extra: {}, name: { required: true } };

    expect(mapPositionals(["foo"], defs)).toMatchObject({ extra: "foo", name: undefined });
  });

  test("extra positionals silently dropped", () => {
    const defs: Record<string, PositionalDefinition> = { name: { required: true } };
    const result = mapPositionals(["foo", "bar", "baz"], defs);

    expect(result).toEqual({ name: "foo" });
  });
});

describe("validatePositionals", () => {
  test("skips non-required", () => {
    const defs: Record<string, PositionalDefinition> = { optional: { required: false } };
    const result = validatePositionals({ optional: undefined }, defs);
    expect(result).toBeNull();
  });
});

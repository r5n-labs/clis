import { describe, expect, test } from "bun:test";
import { demoInTerminal, GUIDED_CLI, guided } from "./helpers/demo";

const FAILING_MODES = ["throw", "reject", "malformed", "slow", "hang"];
const HELP_FORMS = [["--help"], ["--help", "--json"], ["help", "--json"], []];
const CHATTER = ["hook chatter log", "hook chatter write"];

describe("a hook that fails", () => {
  test.each(FAILING_MODES.flatMap((mode) => HELP_FORMS.map((argv) => ({ argv, mode }))))(
    "leaves help as it is without a hook: $mode $argv",
    ({ argv, mode }) => {
      const result = guided(argv, { GUIDED_SUGGEST: mode });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe(guided(argv).stdout);
      expect(result.stdout).not.toContain("Suggested:");
      if (argv.includes("--json")) expect(JSON.parse(result.stdout).suggestions).toEqual([]);
    },
  );

  test.each([[["--help"]], [["--help", "--json"]]])(
    "lets %j exit instead of waiting for a hook that never settles and keeps a timer alive",
    (argv) => {
      const result = guided(argv, { GUIDED_SUGGEST: "hang" });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe(guided(argv).stdout);
    },
  );
});

describe("a hook that settles but leaves a timer running", () => {
  test.each([[["--help"]], [["--help", "--json"]], [[]]])("still lets %j exit once the help is written", (argv) => {
    const result = guided(argv, { GUIDED_SUGGEST: "leak" });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(guided(argv, { GUIDED_SUGGEST: "ok" }).stdout);
    expect(result.stdout).toContain("guided start --create");
  });
});

describe("output a hook writes", () => {
  test.each([[["--help"]], [["--help", "--json"]]])("goes to stderr and never to stdout: %j", (argv) => {
    const result = guided(argv, { GUIDED_SUGGEST: "chatter" });

    expect(result.exitCode).toBe(0);
    for (const line of CHATTER) {
      expect(result.stdout).not.toContain(line);
      expect(result.stderr).toContain(line);
    }
  });

  test("leaves the help itself on stdout", () => {
    const result = guided(["--help"], { GUIDED_SUGGEST: "chatter" });

    expect(result.stdout).toStartWith("Guided v2.0.0\nA guided demo CLI\n\nSuggested:\n");
  });
});

describe("a hook that prompts on a terminal", () => {
  test("cannot show its prompt and leaves the help without suggestions", async () => {
    const cli = demoInTerminal(["--help"], { env: { GUIDED_SUGGEST: "prompt" }, script: GUIDED_CLI });

    expect(await cli.exited()).toBe(0);
    expect(cli.output()).toContain("Usage:");
    expect(cli.output()).not.toContain("Suggested:");
    expect(cli.output()).not.toContain("Hook question?");
  });
});

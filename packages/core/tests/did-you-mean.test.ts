import { describe, expect, test } from "bun:test";
import { type DemoResult, demo, guided, tiers } from "./helpers/demo";

const USAGE_EXIT_CODE = 2;

function jsonHint(run: (argv: readonly string[]) => DemoResult, argv: readonly string[]): string {
  const result = run([...argv, "--json"]);
  expect(result.exitCode).toBe(USAGE_EXIT_CODE);
  return JSON.parse(result.stdout).error.hint;
}

describe("did you mean", () => {
  test.each([
    { argv: ["zzzzzzzzzzzz"], usage: 'Run "demo --help" for usage.' },
    { argv: ["bogus"], usage: 'Run "demo --help" for usage.' },
    { argv: ["x"], usage: 'Run "demo --help" for usage.' },
    { argv: ["stone", "bogus"], usage: 'Run "demo stone --help" for usage.' },
    { argv: ["help", "stone", "bogus"], usage: 'Run "demo stone --help" for usage.' },
    { argv: ["greet", "Ada", "--bogus"], usage: 'Run "demo greet --help" for usage.' },
    { argv: ["plain", "--jsn"], usage: 'Run "demo plain --help" for usage.' },
  ])("suggests nothing for a word far from every candidate: $argv", ({ argv, usage }) => {
    const text = demo(argv);

    expect(text).toMatchObject({ exitCode: USAGE_EXIT_CODE, stdout: "" });
    expect(text.stderr).not.toContain("Did you mean");
    expect(jsonHint(demo, argv)).toBe(usage);
  });

  test.each([
    { argv: ["gret"], hint: 'Did you mean "greet"? Run "demo --help" for usage.' },
    { argv: ["stone", "delet"], hint: 'Did you mean "delete"? Run "demo stone --help" for usage.' },
    { argv: ["greet", "Ada", "--lowd"], hint: 'Did you mean "--loud"? Run "demo greet --help" for usage.' },
    { argv: ["greet", "Ada", "--salut"], hint: 'Did you mean "--salutation"? Run "demo greet --help" for usage.' },
    { argv: ["st"], hint: 'Did you mean "start", "stone" or "status"? Run "guided --help" for usage.', cli: guided },
    { argv: ["supervize"], hint: 'Did you mean "supervise"? Run "guided --help" for usage.', cli: guided },
    { argv: ["pu"], hint: 'Did you mean "pull" or "push"? Run "tiers --help" for usage.', cli: tiers },
  ])("suggests close or prefixed candidates and keeps the usage line: $argv", ({ argv, hint, cli = demo }) => {
    expect(jsonHint(cli, argv)).toBe(hint);
    expect(cli(argv).stderr).toContain(hint);
  });

  test("points help typed at a group level at the group's help", () => {
    expect(jsonHint(demo, ["stone", "help"])).toBe('Run "demo stone --help" for usage.');
  });

  test.each([[["creat"]], [["servic"]], [["migrat"]]])("never suggests a retired command: %j", (argv) => {
    const hint = jsonHint(guided, argv);

    for (const name of ["create", "service", "migrate"]) expect(hint).not.toContain(`"${name}"`);
  });

  test("gives a short unknown option no suggestion", () => {
    expect(jsonHint(demo, ["greet", "Ada", "-z"])).toBe('Run "demo greet --help" for usage.');
  });
});

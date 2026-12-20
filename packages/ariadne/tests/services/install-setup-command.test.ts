import { describe, expect, test } from "bun:test";
import { UsageError } from "@r5n/cli-core";
import { parseSetupCommand } from "../../src/services/install/setup";
import { exitFrom } from "../helpers/errors";

const DOLLAR = "$";
const BRACED = `${DOLLAR}{`;
const NO_BREAK_SPACE = " ";
const NEEDS_SHELL = (found: string): string => `--run-setup holds '${found}', which needs a shell`;
const ASSIGNMENT = (word: string): string =>
  `--run-setup starts with the variable assignment '${word}', which needs a shell`;
const SHELL_HINT =
  "run.setup runs one command without a shell: quote the character, or wrap the command in sh -c '<command>' or a script";

const ACCEPTED: readonly (readonly [string, readonly string[]])[] = [
  ["bun install --frozen-lockfile --ignore-scripts", ["bun", "install", "--frozen-lockfile", "--ignore-scripts"]],
  ["  bun\tinstall   ", ["bun", "install"]],
  [`"bun" install --filter="a b" '--flag=c d'`, ["bun", "install", "--filter=a b", "--flag=c d"]],
  ["bun install --cwd=path\\ with\\ spaces", ["bun", "install", "--cwd=path with spaces"]],
  ['bun install --label="say \\"hi\\""', ["bun", "install", '--label=say "hi"']],
  ['echo "cost \\$5" "a\\\\b" "keep \\x"', ["echo", "cost $5", "a\\b", "keep \\x"]],
  ['echo "tick \\` here"', ["echo", "tick ` here"]],
  ['echo "one\\\ntwo"', ["echo", "onetwo"]],
  ["echo 'single \\ and \" and $HOME and `x`'", ["echo", 'single \\ and " and $HOME and `x`']],
  ["sh -c 'line one\nline two'", ["sh", "-c", "line one\nline two"]],
  ['echo "first\nsecond"', ["echo", "first\nsecond"]],
  ["bun \\\ninstall", ["bun", "install"]],
  ["bun\\ install", ["bun install"]],
  ["\\$HOME \\* \\~ \\#", ["$HOME", "*", "~", "#"]],
  [`echo a${NO_BREAK_SPACE}b`, ["echo", `a${NO_BREAK_SPACE}b`]],
  ["sh -c 'bun install && bun run build > build.log'", ["sh", "-c", "bun install && bun run build > build.log"]],
  ["bun add pkg@~1.2 --filter=a#b 'build*'", ["bun", "add", "pkg@~1.2", "--filter=a#b", "build*"]],
  ["bun install FOO=1", ["bun", "install", "FOO=1"]],
  ['"FOO=1" bun install', ["FOO=1", "bun", "install"]],
  ["FOO\\=1 bun", ["FOO=1", "bun"]],
  ['""~ ""#', ["~", "#"]],
];

const REFUSED: readonly (readonly [string, string])[] = [
  ["bun install && bun run build", NEEDS_SHELL("&&")],
  ["bun install || true", NEEDS_SHELL("||")],
  ["bun install | tee setup.log", NEEDS_SHELL("|")],
  ["bun install &", NEEDS_SHELL("&")],
  ["bun install; bun test", NEEDS_SHELL(";")],
  ["bun install < input", NEEDS_SHELL("<")],
  ["bun install > setup.log", NEEDS_SHELL(">")],
  ["bun install 2>&1", NEEDS_SHELL(">&")],
  ["(cd sub && bun install)", NEEDS_SHELL("(")],
  ["bun install)", NEEDS_SHELL(")")],
  ["rm -f *.tmp", NEEDS_SHELL("*")],
  ["ls file?.txt", NEEDS_SHELL("?")],
  ["ls [ab].txt", NEEDS_SHELL("[")],
  ["bun run build:{a,b}", NEEDS_SHELL("{")],
  ["bun run }", NEEDS_SHELL("}")],
  ["echo $HOME", NEEDS_SHELL("$")],
  ["bun run $(echo build)", NEEDS_SHELL("$(")],
  [`echo ${BRACED}HOME}`, NEEDS_SHELL(BRACED)],
  [`echo "${BRACED}HOME}"`, NEEDS_SHELL(BRACED)],
  ['echo "$HOME"', NEEDS_SHELL("$")],
  ["echo `id`", NEEDS_SHELL("`")],
  ['echo "`id`"', NEEDS_SHELL("`")],
  ["cat ~/setup.txt", NEEDS_SHELL("~")],
  ["bun install # comment", NEEDS_SHELL("#")],
  ["bun install\nbun test", "--run-setup holds a line break, which needs a shell"],
  ["FOO=1 bun install", ASSIGNMENT("FOO=1")],
  ['FOO="a b" bun install', ASSIGNMENT("FOO=a b")],
  ["_x1= bun", ASSIGNMENT("_x1=")],
  ["", "--run-setup needs a command"],
  [" \t ", "--run-setup needs a command"],
  ['bun "" install', "--run-setup has an empty argument"],
  ["bun ' ' install", "--run-setup has an empty argument"],
  ['""', "--run-setup has an empty argument"],
  ['bun "install', "--run-setup has an unclosed quote"],
  ["bun 'install", "--run-setup has an unclosed quote"],
  ["bun install\\", "--run-setup ends with a lone backslash"],
];

describe("parseSetupCommand", () => {
  test.each(ACCEPTED)("splits %p into argv without a shell", (command, argv) => {
    expect(parseSetupCommand(command)).toEqual([...argv]);
  });

  test.each(REFUSED)("refuses %p with a usage error that names what it found", (command, message) => {
    const error = exitFrom(() => parseSetupCommand(command));

    expect(error).toBeInstanceOf(UsageError);
    expect(error.exitCode).toBe(2);
    expect(error.message).toBe(message);
  });

  test("tells how to keep shell syntax: quote it, or wrap the command in sh -c or a script", () => {
    expect(exitFrom(() => parseSetupCommand("bun install && bun test")).hint).toBe(SHELL_HINT);
    expect(exitFrom(() => parseSetupCommand("FOO=1 bun")).hint).toBe(SHELL_HINT);
  });
});

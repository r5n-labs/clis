import { describe, expect, test } from "bun:test";
import {
  COMMAND_TIERS,
  type CommandShape,
  createCommandFactory,
  isCommandTier,
  positionals,
  type RequestKind,
  type ResolvedRequest,
  resolveRequest,
} from "../index";
import { guidedCommands, guidedRetired } from "./fixtures/guided-commands";
import { guided } from "./helpers/demo";

const USAGE_EXIT_CODE = 2;
const BIN = "guided";

type Case = { argv: string[] } & ResolvedRequest;

const commands: readonly CommandShape[] = guidedCommands;

function request(argv: string[], kind: RequestKind, path: string[] = [], json = false): Case {
  return { argv, json, kind, path };
}

const ROUTED: Case[] = [
  request([], "help"),
  request(["--help"], "help"),
  request(["--json"], "help", [], true),
  request(["-i"], "menu"),
  request(["-v"], "version"),
  request(["-v", "--json"], "version", [], true),
  request(["--help", "-v"], "help"),
  request(["-i", "-h"], "help"),
  request(["help"], "help"),
  request(["help", "--all"], "help"),
  request(["help", "stone", "merge"], "help", ["stone", "merge"]),
  request(["help", "start", "a", "b"], "help", ["start"]),
  request(["help", "stone", "0001", "--json"], "help", ["stone"], true),
  request(["help", "stone", "--", "merge"], "help", ["stone"]),
  request(["help", "stone", "--", "list"], "help", ["stone"]),
  request(["-h", "stone", "--", "list"], "help", ["stone"]),
  request(["stone", "--help"], "help", ["stone"]),
  request(["-h", "stone", "merge"], "help", ["stone", "merge"]),
  request(["stone", "-h", "merge"], "help", ["stone", "merge"]),
  request(["stone", "merge", "extra", "--help"], "help", ["stone", "merge"]),
  request(["stone"], "command", ["stone"]),
  request(["stone", "0001"], "command", ["stone"]),
  request(["stone", "merge", "--json"], "command", ["stone", "merge"], true),
  request(["--json", "start", "a"], "command", ["start"], true),
  request(["start", "--count", "2", "a"], "command", ["start"]),
  request(["supervise"], "command", ["supervise"]),
];

const RETIRED: Case[] = [
  request(["create", "--count", "3"], "command", ["create"]),
  request(["stone", "list"], "command", ["stone", "list"]),
  request(["service", "print", "x"], "command", ["service", "print"]),
  request(["service", "status"], "command", ["service"]),
  request(["help", "service"], "help", ["service"]),
  request(["help", "stone", "--all", "list"], "help", ["stone", "list"]),
  request(["migrate", "--help"], "help", ["migrate"]),
];

const REJECTED: Case[] = [
  request(["bogus"], "command"),
  request(["--bogus"], "command"),
  request(["--help", "--help"], "command"),
  request(["help", "--bogus"], "command"),
  request(["help", "stone", "merge", "--bogus"], "command"),
  request(["help", "bogus"], "command"),
  request(["stone", "merge", "--bogus"], "command", ["stone", "merge"]),
  request(["-v", "status"], "command", ["status"]),
  request(["-i", "stone", "merge"], "command", ["stone", "merge"]),
  request(["-v", "create"], "command", ["create"]),
];

function expectRouted({ argv, json, kind, path }: Case): void {
  const result = guided(argv);
  const full = [BIN, ...path].join(" ");
  if (kind === "menu") {
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain("Interactive mode requires a terminal");
    return;
  }

  expect(result.exitCode).toBe(0);
  const document = json ? JSON.parse(result.stdout) : undefined;
  const firstLine = result.stdout.split("\n")[0];
  if (kind === "version") expect(document?.version ?? firstLine).toBe(json ? "2.0.0" : "Guided 2.0.0");
  if (kind === "command") expect(document?.ran ?? firstLine).toBe(json ? full : `ran ${full}`);
  if (kind === "help" && path.length === 0) expect(document?.bin ?? firstLine).toBe(json ? BIN : "Guided v2.0.0");
  if (kind === "help" && path.length > 0) expect(document?.path ?? firstLine).toBe(full);
}

describe("resolveRequest", () => {
  test.each(ROUTED)("resolves $argv to a $kind request for $path", ({ argv, ...expected }) => {
    expect(resolveRequest(commands, argv, guidedRetired)).toEqual(expected);
  });

  test.each(ROUTED)("agrees with where the CLI routes $argv", (routed) => {
    expectRouted(routed);
  });

  test.each(RETIRED)("names the retired path for $argv", ({ argv, ...expected }) => {
    expect(resolveRequest(commands, argv, guidedRetired)).toEqual(expected);

    const result = guided([...argv, "--json"]);
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "RetiredCommand",
      message: `"${[BIN, ...expected.path].join(" ")}" was removed`,
    });
  });

  test("treats a retired path as unknown when it is not given the retired list", () => {
    expect(resolveRequest(commands, ["stone", "list"])).toEqual({ json: false, kind: "command", path: ["stone"] });
    expect(resolveRequest(commands, ["create"])).toEqual({ json: false, kind: "command", path: [] });
  });

  test.each(REJECTED)("never throws for argv that routing rejects: $argv", ({ argv, ...expected }) => {
    expect(resolveRequest(commands, argv, guidedRetired)).toEqual(expected);
    expect(guided(argv).exitCode).toBe(USAGE_EXIT_CODE);
  });

  test.each([
    { argv: ["exec", "bun", "--json"], json: false },
    { argv: ["exec", "--", "bun", "--json"], json: false },
    { argv: ["exec", "-C", "dir", "bun", "-j"], json: false },
    { argv: ["--json", "exec", "bun"], json: true },
    { argv: ["exec", "--json", "--", "bun", "-h"], json: true },
  ])("reads --json only outside the operands of a passthrough command: $argv", ({ argv, json }) => {
    const defineCommand = createCommandFactory();
    const exec = defineCommand({
      args: { cwd: { alias: "C", type: "string" } },
      description: "Run a child",
      json: true,
      name: "exec",
      passthrough: true,
      positionals: positionals({ command: { required: true, variadic: true } }),
      run: async () => {},
    });

    expect(resolveRequest([exec], argv)).toEqual({ json, kind: "command", path: ["exec"] });
  });
});

describe("tier exports", () => {
  test("lists the tiers in order from the package root", () => {
    expect(COMMAND_TIERS).toEqual(["primary", "advanced", "internal"]);
  });

  test.each(["primary", "advanced", "internal"])("recognises %s as a tier", (tier) => {
    expect(isCommandTier(tier)).toBe(true);
  });

  test.each(["", "Primary", "hidden", "secondary"])("rejects %j as a tier", (value) => {
    expect(isCommandTier(value)).toBe(false);
  });
});

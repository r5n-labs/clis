import { realpathSync } from "node:fs";
import { constants } from "node:os";
import { delimiter, isAbsolute } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { type PathEnvironment, whichAbsolute } from "../absolute-path";
import { TRUST_ENVIRONMENT_VARIABLE } from "../trust/status";
import { escapedText } from "./escape";
import { isWithin } from "./inside";

export type SessionEnvironment = { environment: Record<string, string>; dropped: string[] };
export type SessionOptions = { cwd: string; environment: Record<string, string> };

const HIDING_VARIABLES = ["CLAUDE_CODE_SIMPLE", "CLAUDE_CODE_SAFE_MODE", "CLAUDE_CODE_RESTRICTED"];
const ENABLED_WORDS = new Set(["1", "true", "yes", "on"]);
const SIGNAL_EXIT_OFFSET = 128;
const ABSENT_ENTRY = "(empty)";
const IGNORED_SIGNAL = "SIGINT";
const FORWARDED_SIGNALS = ["SIGTERM", "SIGHUP"] as const;

export function requireVisibleSkills(environment: PathEnvironment = process.env): void {
  const hiding = HIDING_VARIABLES.find((name) => ENABLED_WORDS.has((environment[name] ?? "").trim().toLowerCase()));
  if (hiding === undefined) return;
  throw new Exit(
    `${hiding} is set, so Claude Code hides every skill and would not know /ariadne-setup`,
    `Unset ${hiding} for this command, then run it again`,
    FAILURE_EXIT_CODE,
    { tag: "SkillsHidden" },
  );
}

export function sessionEnvironment(environment: PathEnvironment = process.env): SessionEnvironment {
  const entries = environment.PATH === undefined ? [] : environment.PATH.split(delimiter);
  const kept = Object.entries(environment).flatMap(([name, value]) =>
    value === undefined || name === TRUST_ENVIRONMENT_VARIABLE || name === "PATH" ? [] : [[name, value] as const],
  );
  const path = entries.filter(isAbsolute).join(delimiter);
  return {
    dropped: entries.filter((entry) => !isAbsolute(entry)).map((entry) => escapedText(entry || ABSENT_ENTRY)),
    environment: Object.fromEntries(environment.PATH === undefined ? kept : [...kept, ["PATH", path]]),
  };
}

export function resolveClaude(root: string, environment: PathEnvironment): string {
  const found = whichAbsolute("claude", environment);
  if (found === null) {
    throw new Exit(
      "Claude Code (claude) is not in an absolute entry of PATH",
      "Install Claude Code and put its directory in PATH as an absolute path: ari ignores relative entries, which a repository can fill",
      FAILURE_EXIT_CODE,
      { tag: "ClaudeNotFound" },
    );
  }
  const real = realpathSync(found);
  if (!isWithin(realpathSync(root), real)) return found;
  throw new Exit(
    `claude resolves to ${escapedText(real)}, inside this repository, so ari will not start it`,
    "Start the setup with a Claude Code that is installed outside the repository",
    FAILURE_EXIT_CODE,
    { tag: "ClaudeInsideRepository" },
  );
}

export async function runSession(argv: string[], { cwd, environment }: SessionOptions): Promise<number> {
  let child: Bun.Subprocess | undefined;
  const listeners: [NodeJS.Signals, () => void][] = [
    [IGNORED_SIGNAL, () => undefined],
    ...FORWARDED_SIGNALS.map((signal): [NodeJS.Signals, () => void] => [signal, () => child?.kill(signal)]),
  ];
  for (const [signal, listener] of listeners) process.on(signal, listener);
  try {
    child = startSession(argv, cwd, environment);
    return exitCodeOf(child, await child.exited);
  } finally {
    for (const [signal, listener] of listeners) process.off(signal, listener);
  }
}

function startSession(argv: string[], cwd: string, environment: Record<string, string>): Bun.Subprocess {
  try {
    return Bun.spawn(argv, { cwd, env: environment, stderr: "inherit", stdin: "inherit", stdout: "inherit" });
  } catch (cause) {
    throw new Exit(
      `Could not start ${escapedText(argv[0] ?? "claude")}`,
      "Check that the file is an executable program, then run the command again",
      FAILURE_EXIT_CODE,
      { cause, tag: "ClaudeStartFailed" },
    );
  }
}

function exitCodeOf(child: Bun.Subprocess, awaited: number): number {
  if (child.exitCode !== null) return child.exitCode;
  const signal = signalNumber(child.signalCode);
  return signal === undefined ? awaited : SIGNAL_EXIT_OFFSET + signal;
}

function signalNumber(code: NodeJS.Signals | number | null): number | undefined {
  if (code === null) return undefined;
  return typeof code === "number" ? code : constants.signals[code];
}

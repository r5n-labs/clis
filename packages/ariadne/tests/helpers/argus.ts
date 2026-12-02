import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type FakeArgus = {
  directory: string;
  command: string;
  respond: (stdout: string, exitCode?: number) => void;
  hook: (script: string) => void;
  calls: () => string[][];
  environments: () => string[];
  directories: () => string[];
};

export type ArgusResult = {
  path: string;
  line?: number;
  target?: string;
  question?: string;
  status?: "checked" | "pending" | "blocked";
  flagged?: boolean;
  choice?: string;
  confidence?: number;
};

const EXECUTABLE_MODE = 0o755;
const SHIM = [
  "#!/bin/sh",
  'dir=$(dirname "$0")',
  'printf \'%s\\0\' "$@" > "$dir/args.$$"',
  'env | sort > "$dir/env.$$"',
  'pwd > "$dir/cwd.$$"',
  'if [ -f "$dir/hook.sh" ]; then . "$dir/hook.sh"; fi',
  'cat "$dir/stdout.json"',
  'exit "$(cat "$dir/exit-code" 2>/dev/null || echo 0)"',
  "",
].join("\n");

export function fakeArgus(parent: string): FakeArgus {
  const directory = join(parent, "argus-bin");
  mkdirSync(directory, { recursive: true });
  const command = join(directory, "argus");
  writeFileSync(command, SHIM);
  chmodSync(command, EXECUTABLE_MODE);
  const written = (prefix: string): string[] =>
    existsSync(directory)
      ? readdirSync(directory)
          .filter((name) => name.startsWith(`${prefix}.`))
          .sort()
          .map((name) => readFileSync(join(directory, name), "utf8"))
      : [];
  return {
    calls: () => written("args").map((text) => text.split("\0").slice(0, -1)),
    command,
    directories: () => written("cwd").map((text) => text.trim()),
    directory,
    environments: () => written("env"),
    hook: (script) => writeFileSync(join(directory, "hook.sh"), `${script}\n`),
    respond: (stdout, exitCode = 0) => {
      writeFileSync(join(directory, "stdout.json"), stdout);
      writeFileSync(join(directory, "exit-code"), String(exitCode));
    },
  };
}

export function argusReport(root: string, results: readonly ArgusResult[]): string {
  return JSON.stringify({
    formatVersion: 2,
    model: "jev-1.13.0",
    results: results.map((result, index) => {
      const status = result.status ?? "checked";
      return {
        concernProbability: 0,
        definitionId: "d".repeat(64),
        evaluation:
          status === "checked"
            ? {
                answer: {
                  choice: result.choice ?? "unexpected",
                  confidence: result.confidence ?? 0.9,
                  probabilities: {},
                  type: "choice",
                },
              }
            : null,
        flagged: result.flagged ?? true,
        group: "methods",
        line: result.line ?? index + 1,
        path: result.path,
        question: result.question ?? "naming-accuracy",
        reviewId: String(index).padStart(64, "0"),
        status,
        target: result.target ?? `${result.path}.target${index}`,
      };
    }),
    root,
    snapshotId: null,
    summary: { checked: 0, pending: 0 },
  });
}

export function argusFailure(message: string): string {
  return JSON.stringify({ error: { _tag: "Exit", causes: [], exitCode: 1, hint: null, message } });
}

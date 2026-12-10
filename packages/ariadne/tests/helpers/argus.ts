import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type FakeArgus = {
  directory: string;
  command: string;
  respond: (stdout: string, exitCode?: number) => void;
  respondTo: (path: ArgusCommandPath, stdout: string, exitCode?: number) => void;
  hook: (script: string) => void;
  calls: () => string[][];
  paths: () => string[];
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
  reviewId?: string;
};
export type ArgusSnapshotFile = { snapshotId: string; verdictFile: string };
export type ArgusCommandPath = "run --dry-run" | "run" | "report create" | "report verify";

const EXECUTABLE_MODE = 0o755;
const SHIM = [
  "#!/bin/sh",
  'dir=$(dirname "$0")',
  'n=$(printf "%03d" "$(ls "$dir" | grep -c "^args\\.")")',
  'printf \'%s\\0\' "$@" > "$dir/args.$n"',
  'env | sort > "$dir/env.$n"',
  'pwd > "$dir/cwd.$n"',
  'if [ -f "$dir/hook.sh" ]; then . "$dir/hook.sh"; fi',
  'case "$1 $2" in',
  '  "run --dry-run"*) path="run --dry-run" ;;',
  '  "report "*) path="report $2" ;;',
  '  *) path="$1" ;;',
  "esac",
  'if [ -f "$dir/stdout.$path.json" ]; then',
  '  cat "$dir/stdout.$path.json"',
  '  exit "$(cat "$dir/exit-code.$path" 2>/dev/null || echo 0)"',
  "fi",
  'cat "$dir/stdout.json"',
  'exit "$(cat "$dir/exit-code" 2>/dev/null || echo 0)"',
  "",
].join("\n");

function commandPath(argv: readonly string[]): string {
  const [first = "", second = ""] = argv;
  if (first === "run" && second === "--dry-run") return "run --dry-run";
  return first === "report" ? `report ${second}` : first;
}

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
  const calls = (): string[][] => written("args").map((text) => text.split("\0").slice(0, -1));
  return {
    calls,
    command,
    directories: () => written("cwd").map((text) => text.trim()),
    directory,
    environments: () => written("env"),
    paths: () => calls().map(commandPath),
    hook: (script) => writeFileSync(join(directory, "hook.sh"), `${script}\n`),
    respond: (stdout, exitCode = 0) => {
      writeFileSync(join(directory, "stdout.json"), stdout);
      writeFileSync(join(directory, "exit-code"), String(exitCode));
    },
    respondTo: (path, stdout, exitCode = 0) => {
      writeFileSync(join(directory, `stdout.${path}.json`), stdout);
      writeFileSync(join(directory, `exit-code.${path}`), String(exitCode));
    },
  };
}

export type ArgusSkipped = { path: string; reason: string };

export function argusReport(
  root: string,
  results: readonly ArgusResult[],
  snapshot?: ArgusSnapshotFile,
  skipped?: readonly ArgusSkipped[],
): string {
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
        reviewId: result.reviewId ?? String(index).padStart(64, "0"),
        status,
        target: result.target ?? `${result.path}.target${index}`,
      };
    }),
    root,
    snapshotId: snapshot?.snapshotId ?? null,
    summary: { checked: 0, pending: 0 },
    ...(snapshot === undefined ? {} : { verdictFile: snapshot.verdictFile }),
    ...(skipped === undefined ? {} : { skipped }),
  });
}

export function argusFailure(message: string): string {
  return JSON.stringify({ error: { _tag: "Exit", causes: [], exitCode: 1, hint: null, message } });
}

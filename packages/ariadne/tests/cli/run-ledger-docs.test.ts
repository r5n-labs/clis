import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = join(import.meta.dir, "..", "..");
const ROOT = join(PACKAGE, "..", "..");
const PARSERS = ["claude-json", "claude-stream-json", "codex-jsonl", "gemini-json", "gemini-stream-json"];
const DOCTOR_CHECKS = ["run lock", "run leases", "run worktrees", "run agent groups", "run branch", "run setup"];
const LINE_KEYS = {
  exit: [
    "n",
    "role",
    "pid",
    "pgid",
    "start",
    "durationMs",
    "exitCode",
    "signal",
    "timedOut",
    "truncated",
    "interrupted",
    "outputBytes",
    "usage",
    "error",
  ],
  launch: ["n", "role", "turn", "stage", "agent", "model", "command", "attempts", "cwd", "log"],
  settled: ["turn", "stage", "outcome", "attempts", "tree", "failing", "fault"],
};
const COMMON_KEYS = ["v", "type", "run", "task", "at"];
const REPORT_KEYS = ["turnCount", "durationMs", "tokens", "costUsd", "usageTurns", "log", "tail", "interruptedLog"];

function read(...path: string[]): string {
  return readFileSync(join(...path), "utf8");
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const level = heading.split(" ")[0] ?? "";
  const rest = text.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

function missing(text: string, names: readonly string[]): string[] {
  return names.filter((name) => !text.includes(name));
}

describe("the run ledger's documentation", () => {
  test("the README has a Run ledger part under Unattended runs", () => {
    const unattended = section(read(PACKAGE, "README.md"), "## Unattended runs");
    const text = section(unattended, "### Run ledger");

    expect(
      missing(text, [
        "run/turns/",
        "run/logs/",
        "0600",
        "run.usage",
        ...PARSERS,
        "turnCount",
        "ari doctor",
        "review.agent",
        '"roles": ["task"]',
        "never into the entry that `review.agent` names",
      ]),
    ).toEqual([]);
  });

  test("the reference names every line type and key, the logs, the parsers, the report keys and the checks", () => {
    const text = read(PACKAGE, "docs", "reference.md");

    expect(
      missing(text, [
        ...Object.keys(LINE_KEYS).map((type) => `\`${type}\``),
        ...[...COMMON_KEYS, ...Object.values(LINE_KEYS).flat()].map((key) => `\`${key}\``),
        "<task>-<n>.log",
        "<task>-<n>-review.log",
        "run.usage",
        ...PARSERS,
        "agentTurns",
        ...REPORT_KEYS.map((key) => `\`${key}\``),
        "[ari] stopped reading output",
        ...DOCTOR_CHECKS.map((name) => `\`${name}\``),
        "CLEF_API_URL",
        "CLEF_FLASH_API_KEY",
      ]),
    ).toEqual([]);
  });

  test("the design, the package guide and the security policy follow", () => {
    expect(missing(read(PACKAGE, "docs", "design.md"), ["run/turns/", "run/logs/", "run/locks/turns.lock"])).toEqual(
      [],
    );
    expect(read(PACKAGE, "AGENTS.md")).toContain("services/run-ledger/");
    expect(missing(read(ROOT, "SECURITY.md"), ["run/logs/", "`tail`", "0600", "CLEF_API_URL"])).toEqual([]);
  });
});

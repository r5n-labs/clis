import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stableStringify } from "../../src/domain/json";
import { CLI_ENTRY, cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";
import { editConfig, PASS_VERDICT } from "./run";
import { runDirectory } from "./run-queue";
import type { ContractFields } from "./tasks";

export type LedgerLine = Record<string, unknown> & { type: string; task: string; run: string };
export type RawLine = { text: string; value: LedgerLine | null };
export type LedgerAgent = { seen: () => { cwd: string; run: string }[] };

export const MODE_MASK = 0o777;
export const PRIVATE_FILE = 0o600;
export const PRIVATE_DIRECTORY = 0o700;
export const LAUNCH_KEYS = [
  "agent",
  "at",
  "attempts",
  "command",
  "cwd",
  "log",
  "model",
  "n",
  "role",
  "run",
  "stage",
  "task",
  "turn",
  "type",
  "v",
];
export const EXIT_KEYS = [
  "at",
  "durationMs",
  "error",
  "exitCode",
  "interrupted",
  "n",
  "outputBytes",
  "pgid",
  "pid",
  "role",
  "run",
  "signal",
  "start",
  "task",
  "timedOut",
  "truncated",
  "type",
  "usage",
  "v",
];
export const SETTLED_KEYS = [
  "at",
  "attempts",
  "failing",
  "fault",
  "outcome",
  "run",
  "stage",
  "task",
  "tree",
  "turn",
  "type",
  "v",
];
export const REVIEWED_PACK = [
  "name: reviewed",
  "description: Implement, then an agent reviews",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "      - { kind: review }",
  "",
].join("\n");

const SEEN_SEPARATOR = "\t";
const PASSED_VARIABLES = ["ARI_TRUST_CONFIG", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"];

export function turnsDirectory(repo: TestRepo): string {
  return join(runDirectory(repo), "turns");
}

export function turnsPath(repo: TestRepo, run: string): string {
  return join(turnsDirectory(repo), `${run}.jsonl`);
}

export function logsDirectory(repo: TestRepo, run?: string): string {
  return run === undefined ? join(runDirectory(repo), "logs") : join(runDirectory(repo), "logs", run);
}

export function rawTurns(repo: TestRepo, run: string): RawLine[] {
  const path = turnsPath(repo, run);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((text) => text.length > 0)
    .map((text) => ({ text, value: parsedLine(text) }));
}

export function turnsOf(repo: TestRepo, run: string, task?: string): LedgerLine[] {
  return rawTurns(repo, run).flatMap(({ value }) =>
    value === null || (task !== undefined && value.task !== task) ? [] : [value],
  );
}

export function modeOf(path: string): number {
  return statSync(path).mode & MODE_MASK;
}

export function runIds(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .map((name) => name.replace(/\.jsonl$/, ""))
    .sort();
}

export function ledgerAgent(
  repo: TestRepo,
  script: string,
  options: { name?: string; extra?: Record<string, unknown> } = {},
): LedgerAgent {
  const name = options.name ?? "worker";
  const seen = join(repo.parent, `${name}-seen.log`);
  const command = [
    "sh",
    "-c",
    `printf '%s${SEEN_SEPARATOR}%s\\n' "$PWD" "$ARI_RUN" >> '${seen}'; id=$(basename "$PWD"); ${script}`,
    "agent",
    "{prompt}",
  ];
  editConfig(repo, (config) => {
    config.agents = { ...(config.agents ?? {}), [name]: { command, env: PASSED_VARIABLES, ...options.extra } };
    config.routing = { default: name };
  });
  return {
    seen: () =>
      existsSync(seen)
        ? readFileSync(seen, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => {
              const [cwd = "", run = ""] = line.split(SEEN_SEPARATOR);
              return { cwd, run };
            })
        : [],
  };
}

export function ledgerReviewer(repo: TestRepo, script = `echo '${PASS_VERDICT}'`, name = "judge"): void {
  const command = ["sh", "-c", script, "reviewer", "{prompt}"];
  editConfig(repo, (config) => {
    config.agents = { ...(config.agents ?? {}), [name]: { command, roles: ["review"] } };
    config.review = { agent: name, command: null };
  });
  repo.write(".ari/packs/reviewed.yaml", REVIEWED_PACK);
}

export function reviewedContract(id: string, overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { exists: { run: `ls ${id}/file.txt` } },
    criteria: [{ checks: ["exists"], id: "AC-1", text: `${id}/file.txt exists` }],
    pack: "reviewed",
    scope: [`${id}/**`],
    title: id,
    ...overrides,
  };
}

export function outputFile(repo: TestRepo, name: string, text: string): string {
  const path = join(repo.parent, `${name}.out`);
  writeFileSync(path, text);
  return path;
}

export function numberedLines(count: number): string {
  return `i=1; while [ $i -le ${count} ]; do echo "line $i"; i=$((i+1)); done`;
}

export function holderScript(repo: TestRepo, pidFile: string): string {
  const script = join(repo.parent, "holder.ts");
  writeFileSync(
    script,
    [
      'import { writeFileSync } from "node:fs";',
      'const child = Bun.spawn(["sleep", "60"], { detached: true, stderr: "inherit", stdin: "ignore", stdout: "inherit" });',
      `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
      "child.unref();",
      "",
    ].join("\n"),
  );
  return `'${process.execPath}' '${script}'`;
}

export function heldPid(pidFile: string): number | null {
  return existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8").trim()) : null;
}

export function stopHolder(pidFile: string): void {
  const pid = heldPid(pidFile);
  if (pid === null) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

export function fixtureLease(repo: TestRepo, id: string, fields: Record<string, unknown> = {}): void {
  const directory = join(runDirectory(repo), "tasks");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, `${id}.json`),
    stableStringify({
      action: null,
      agent: null,
      branch: `ari/task/${id}`,
      commit: null,
      fork: "0".repeat(40),
      pid: 999_999,
      reason: null,
      run: "20261209T000000000Z",
      start: null,
      state: "running",
      step: null,
      task: id,
      tip: null,
      unavailableRuns: 0,
      updated: "2026-12-09T00:00:00.000Z",
      version: 1,
      worktree: join(repo.root, ".ari-worktrees", id),
      ...fields,
    }),
  );
}

export function ariShimEnv(repo: TestRepo): Record<string, string> {
  return cliEnv(repo);
}

export { CLI_ENTRY };

function parsedLine(text: string): LedgerLine | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as LedgerLine) : null;
  } catch {
    return null;
  }
}

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { stableStringify } from "../../src/domain/json";
import { type AriResult, ari, ariJson, cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";
import { editConfig, PROMPT_SEPARATOR, promptsIn } from "./run";
import { type ContractFields, contractText } from "./tasks";

export type QueueTask = {
  id: string;
  outcome: string;
  stage: string | null;
  reason: string | null;
  worktree: string | null;
  branch: string | null;
  commit: string | null;
  changed: boolean;
  design: string | null;
  action: { cwd: string; command: string } | null;
  log: string | null;
  worker: { log: string; result: string; exitCode: number | null } | null;
};
export type QueueReport = {
  version: number;
  run: string;
  state: "running" | "finished" | "interrupted" | "failed";
  root: string;
  branch: string;
  tip: string | null;
  diverged: boolean;
  startedAt: string;
  endedAt: string | null;
  reason: string | null;
  warnings: string[];
  tasks: QueueTask[];
  waitingOn: { id: string; dependsOn: string[] }[];
  drafts: { id: string; worktree: string | null }[];
  notOnBranch: string[];
  recovered: { id: string | null; kind: string; detail: string }[];
  kept: { worktree: string; reason: string }[];
  workers: number;
};
export type QueueResult = AriResult & { report: QueueReport };
export type ErrorDocument = { error: { _tag: string; message: string; hint: string; exitCode: number } };
export type QueueAgent = { log: string; turns: () => AgentTurnLog[]; prompts: () => string[] };
export type AgentTurnLog = { cwd: string; run: string };
export type GitShim = { directory: string; log: string; calls: () => GitCall[] };
export type GitCall = { cwd: string; args: string };
export type ShimAnswer = { args: string; cwd: string; exitCode: number; when?: string };
export type ShimHold = { args: string; cwd: string; marker: string; flag: string };
export type ShimInterrupt = { file: string; holds: string };

const EXECUTABLE_MODE = 0o755;
const TURN_SEPARATOR = "\t";
const HOLD_POLL_SECONDS = 0.1;
const INTERRUPT_GRACE_SECONDS = 1;
const LOCK_HOLDER_SECONDS = 600;

export const WORKTREES = ".ari-worktrees";

export function worktreeOf(repo: TestRepo, id: string): string {
  return join(repo.root, WORKTREES, id);
}

export function runDirectory(repo: TestRepo): string {
  return join(repo.root, ".git", "ari", "run");
}

export function basicContract(id: string, overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { exists: { run: `ls ${id}/file.txt` } },
    criteria: [{ checks: ["exists"], id: "AC-1", text: `${id}/file.txt exists` }],
    pack: "basic",
    scope: [`${id}/**`],
    title: id,
    ...overrides,
  };
}

export async function readyTasks(repo: TestRepo, contracts: readonly ContractFields[]): Promise<string[]> {
  const ids: string[] = [];
  for (const fields of contracts) {
    const created = await ariJson<{ id: string; contractPath: string }>(repo, [
      "task",
      "--new",
      fields.title,
      "--pack",
      fields.pack ?? "basic",
    ]);
    repo.write(created.contractPath, contractText(fields));
    ids.push(created.id);
  }
  for (const id of ids) {
    const ready = await ari(repo, ["task", id, "--ready"]);
    if (ready.exitCode !== 0) throw new Error(`ari task ${id} --ready failed: ${ready.stderr}`);
  }
  await repo.commitAll(`tasks ${ids.join(" ")}`);
  return ids;
}

export function queueAgent(repo: TestRepo, script: string, options: { name?: string } = {}): QueueAgent {
  const name = options.name ?? "queue";
  const log = join(repo.parent, `${name}-turns.log`);
  const prompts = join(repo.parent, `${name}-prompts.log`);
  const command = [
    "sh",
    "-c",
    `printf '%s${TURN_SEPARATOR}%s\\n' "$PWD" "$ARI_RUN" >> '${log}'; printf '%s${PROMPT_SEPARATOR}' "$1" >> '${prompts}'; id=$(basename "$PWD"); ${script}`,
    "agent",
    "{prompt}",
  ];
  editConfig(repo, (config) => {
    config.agents = { ...(config.agents ?? {}), [name]: { command } };
    config.routing = { default: name };
  });
  return {
    log,
    prompts: () => promptsIn(prompts),
    turns: () =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => {
              const [cwd = "", run = ""] = line.split(TURN_SEPARATOR);
              return { cwd, run };
            })
        : [],
  };
}

export const WRITE_OWN_FILE = 'mkdir -p "$id" && echo done > "$id/file.txt"';

export function gitShim(
  repo: TestRepo,
  options: {
    killOn?: string;
    killAfter?: string;
    armedBy?: string;
    answer?: ShimAnswer;
    hold?: ShimHold;
    interruptWhen?: ShimInterrupt;
  } = {},
): GitShim {
  const directory = join(repo.parent, "git-shim");
  const log = join(repo.parent, "git-calls.log");
  const marker = join(repo.parent, "git-shim-killed");
  const matched = join(repo.parent, "git-shim-matched");
  const real = Bun.which("git") ?? "git";
  mkdirSync(directory, { recursive: true });
  const armed = options.armedBy === undefined ? "" : `[ -e '${options.armedBy}' ] && `;
  const killRun = `: > '${marker}'; kill -9 $PPID; exit 1`;
  const killOn =
    options.killOn === undefined
      ? ""
      : `case "$*" in ${options.killOn}) if ${armed}[ ! -e '${marker}' ]; then ${killRun}; fi ;; esac\n`;
  const killAfter =
    options.killAfter === undefined
      ? ""
      : `if [ -e '${matched}' ] && [ ! -e '${marker}' ]; then ${killRun}; fi\ncase "$*" in ${options.killAfter}) if ${armed}[ ! -e '${matched}' ]; then : > '${matched}'; fi ;; esac\n`;
  const kill = `${killOn}${killAfter}`;
  const interrupt =
    options.interruptWhen === undefined
      ? ""
      : interruptLine(options.interruptWhen, join(repo.parent, "git-shim-interrupted"));
  const answer = options.answer === undefined ? "" : answerLine(options.answer);
  const hold = options.hold === undefined ? "" : holdLine(options.hold, real);
  writeFileSync(
    join(directory, "git"),
    `#!/bin/sh\nprintf '%s\\t%s\\n' "$PWD" "$*" >> '${log}'\n${kill}${interrupt}${answer}${hold}exec '${real}' "$@"\n`,
  );
  chmodSync(join(directory, "git"), EXECUTABLE_MODE);
  return {
    calls: () =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => {
              const [cwd = "", ...rest] = line.split(TURN_SEPARATOR);
              return { args: rest.join(TURN_SEPARATOR), cwd };
            })
        : [],
    directory,
    log,
  };
}

function interruptLine({ file, holds }: ShimInterrupt, sent: string): string {
  return `if [ ! -e '${sent}' ] && grep -q '${holds}' '${file}' 2>/dev/null; then : > '${sent}'; kill -INT $PPID; sleep ${INTERRUPT_GRACE_SECONDS}; fi\n`;
}

function answerLine({ args, cwd, exitCode, when }: ShimAnswer): string {
  const armed = when === undefined ? "" : `[ -e '${when}' ] && `;
  return `if ${armed}[ "$PWD" = '${cwd}' ]; then case "$*" in *'${args}'*) exit ${exitCode} ;; esac; fi\n`;
}

function holdLine({ args, cwd, flag, marker }: ShimHold, real: string): string {
  const held = `'${real}' "$@"; code=$?; : > '${marker}'; while [ -e '${flag}' ]; do sleep ${HOLD_POLL_SECONDS}; done; exit $code`;
  return `if [ "$PWD" = '${cwd}' ]; then case "$*" in *'${args}'*) ${held} ;; esac; fi\n`;
}

export function holdLeaseLock(repo: TestRepo, id: string): Bun.Subprocess {
  const holder = Bun.spawn(["sleep", String(LOCK_HOLDER_SECONDS)], {
    stderr: "ignore",
    stdin: "ignore",
    stdout: "ignore",
  });
  const path = join(runDirectory(repo), "locks", "tasks", `${id}.lock`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, String(holder.pid));
  return holder;
}

export function shimmedEnv(repo: TestRepo, shim: GitShim, extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: `${shim.directory}:${cliEnv(repo).PATH ?? ""}`, ...extra };
}

export async function runAll(
  repo: TestRepo,
  options: { env?: Record<string, string>; cwd?: string; args?: string[] } = {},
): Promise<QueueResult> {
  const result = await ari(repo, ["run", "--all", ...(options.args ?? []), "--json"], {
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.env === undefined ? {} : { env: options.env }),
  });
  if (result.stdout.length === 0) throw new Error(`ari run --all printed nothing: ${result.stderr}`);
  return { ...result, report: JSON.parse(result.stdout) as QueueReport };
}

export async function runAllRefused(repo: TestRepo, env?: Record<string, string>): Promise<ErrorDocument & AriResult> {
  const result = await ari(repo, ["run", "--all", "--json"], env === undefined ? {} : { env });
  return { ...result, ...(JSON.parse(result.stdout) as ErrorDocument) };
}

export function taskOf(report: QueueReport, id: string): QueueTask {
  const task = report.tasks.find((candidate) => candidate.id === id);
  if (task === undefined) throw new Error(`the report has no task ${id}: ${JSON.stringify(report.tasks)}`);
  return task;
}

export function leaseFiles(repo: TestRepo): string[] {
  const directory = join(runDirectory(repo), "tasks");
  return existsSync(directory) ? readdirSync(directory) : [];
}

export function readLeaseFile(repo: TestRepo, id: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(runDirectory(repo), "tasks", `${id}.json`), "utf8"));
}

export function writeLeaseFile(repo: TestRepo, id: string, lease: Record<string, unknown>): void {
  const directory = join(runDirectory(repo), "tasks");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `${id}.json`), stableStringify(lease));
}

export function writeLockFile(repo: TestRepo, fields: Record<string, unknown>): string {
  const path = join(runDirectory(repo), "lock.json");
  mkdirSync(runDirectory(repo), { recursive: true });
  writeFileSync(
    path,
    stableStringify({
      branch: "ari/integration",
      host: hostname(),
      pid: 999_999,
      root: repo.root,
      run: "20261209T000000000Z",
      start: null,
      startedAt: "2026-12-09T00:00:00.000Z",
      version: 1,
      ...fields,
    }),
  );
  return path;
}

export async function branchHead(repo: TestRepo, branch = "ari/integration"): Promise<string> {
  return repo.git("rev-parse", `refs/heads/${branch}`);
}

export async function commitsOn(repo: TestRepo, range: string): Promise<{ subject: string; body: string }[]> {
  const log = await repo.git("log", "--reverse", "--format=%s%x1f%b%x1e", range);
  return log
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const [subject = "", body = ""] = entry.split("\x1f");
      return { body: body.trim(), subject };
    });
}

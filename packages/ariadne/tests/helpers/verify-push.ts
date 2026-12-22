import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VerifyReport } from "../../src/services/verify";
import { type AriResult, ari, cliEnv, startedTask } from "./cli";
import type { TestRepo } from "./git-repo";
import { type ContractFields, regressionProbe } from "./tasks";
import { CHECK, type FinishedTask, sourceTask } from "./verify";

export type CommandProbe = {
  env: Record<string, string>;
  commands: () => string[];
  gitCalls: () => string[];
  clear: () => void;
};
export type ProbedVerify = { exitCode: number; report: VerifyReport; commands: string[]; gitCalls: string[] };
export type ProbedText = { exitCode: number; lines: string[]; stderr: string; commands: string[]; gitCalls: string[] };

export const NOT_RERUN = "not re-run before the push; ari verify --base <ref> re-runs it";
export const PROBE = "probe";
export const INVARIANT_FILE = "src/invariant.txt";
export const GATE_FILE = "src/gate.txt";
export const GATED_PACK_PATH = ".ari/packs/gated.yaml";
export const REGRESSION_PROBE = "tests/probe.sh";
export const FIXED_APP = "v2\n";
export const BROKEN_APP = "v1\n";
export const UNTRUSTED: Record<string, string> = { ARI_TRUST_CONFIG: "0" };
export const GATED_PACK = [
  "name: gated",
  "description: Build with the project's gate commands, then ship",
  "stages:",
  "  - name: build",
  "    instruction: Build the change and pass the gate commands.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  `      - { kind: command, run: "${PROBE} gate && test -f ${GATE_FILE}" }`,
  `      - { kind: command, run: "${PROBE} second-gate" }`,
  "      - { kind: scope }",
  "  - name: ship",
  "    instruction: Ship the change.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "      - { kind: scope }",
  "",
].join("\n");

const EXECUTABLE_MODE = 0o755;
const LINE_BREAK = "\n";
const SHELL = "#!/bin/sh";

export function commandProbe(repo: TestRepo): CommandProbe {
  const directory = join(repo.parent, "probe-bin");
  const commandLog = join(repo.parent, "probe-commands.log");
  const gitLog = join(repo.parent, "probe-git.log");
  const git = Bun.which("git") ?? "git";
  mkdirSync(directory, { recursive: true });
  executable(join(directory, PROBE), `printf '%s\\n' "$*" >> '${commandLog}'`);
  executable(
    join(directory, "git"),
    [
      `case "$*" in *"worktree add"*|*write-tree*) printf '%s\\n' "$*" >> '${gitLog}' ;; esac`,
      `exec '${git}' "$@"`,
    ].join(LINE_BREAK),
  );
  return {
    clear: () => {
      for (const log of [commandLog, gitLog]) rmSync(log, { force: true });
    },
    commands: () => logLines(commandLog),
    env: { PATH: `${directory}:${cliEnv(repo).PATH ?? ""}` },
    gitCalls: () => logLines(gitLog),
  };
}

export function probed(label: string, then?: string): string {
  return then === undefined ? `${PROBE} ${label}` : `${PROBE} ${label} && ${then}`;
}

export function probedAri(
  repo: TestRepo,
  probe: CommandProbe,
  args: readonly string[],
  env: Record<string, string> = {},
): Promise<AriResult> {
  return ari(repo, args, { env: { ...probe.env, ...env } });
}

export async function probedDone(repo: TestRepo, probe: CommandProbe): Promise<void> {
  const result = await probedAri(repo, probe, ["done"]);
  if (result.exitCode !== 0) throw new Error(`ari done exited ${result.exitCode}: ${result.stderr}${result.stdout}`);
}

export async function verifyProbed(
  repo: TestRepo,
  probe: CommandProbe,
  argv: readonly string[],
  options: { env?: Record<string, string>; cwd?: string } = {},
): Promise<ProbedVerify> {
  probe.clear();
  const result = await ari(repo, ["verify", ...argv, "--json"], {
    cwd: options.cwd,
    env: { ...probe.env, ...options.env },
  });
  if (result.stdout.length === 0) throw new Error(`ari verify ${argv.join(" ")} printed nothing: ${result.stderr}`);
  const report = JSON.parse(result.stdout) as VerifyReport;
  return { commands: probe.commands(), exitCode: result.exitCode, gitCalls: probe.gitCalls(), report };
}

export async function verifyTextProbed(
  repo: TestRepo,
  probe: CommandProbe,
  argv: readonly string[],
): Promise<ProbedText> {
  probe.clear();
  const result = await probedAri(repo, probe, ["verify", ...argv]);
  return {
    commands: probe.commands(),
    exitCode: result.exitCode,
    gitCalls: probe.gitCalls(),
    lines: result.stdout.split(LINE_BREAK),
    stderr: result.stderr,
  };
}

export function basicProbed(overrides: Partial<ContractFields> = {}): ContractFields {
  return sourceTask({
    checks: { works: { run: probed("works", CHECK) }, more: { run: probed("more") }, last: { run: probed("last") } },
    criteria: [{ checks: ["works", "more", "last"], id: "AC-1", text: "The change is done" }],
    invariants: [probed("invariant", `test -f ${INVARIANT_FILE}`)],
    ...overrides,
  });
}

export function gatedProbed(title: string, label: string, file: string): ContractFields {
  return {
    checks: { built: { run: probed(label, `test -f ${file}`) } },
    criteria: [{ checks: ["built"], id: "AC-1", text: "The built file exists" }],
    pack: "gated",
    scope: ["src/**"],
    title,
  };
}

export function bugfixProbed(): ContractFields {
  return { ...regressionProbe("Fix the app", `sh ${REGRESSION_PROBE}`), scope: ["src/**", "tests/**"] };
}

export async function finishProbed(
  repo: TestRepo,
  probe: CommandProbe,
  fields: ContractFields,
  files: Record<string, string>,
): Promise<FinishedTask> {
  const id = await startedTask(repo, fields);
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await probedDone(repo, probe);
  return { finish: await repo.commitAll(`finish ${id}`), id };
}

export async function fixProbed(repo: TestRepo, probe: CommandProbe): Promise<FinishedTask> {
  const id = await startedTask(repo, bugfixProbed());
  repo.write(REGRESSION_PROBE, `${probed("regression")}\ntest "$(cat src/app.txt)" = "v2"\n`);
  await probedDone(repo, probe);
  repo.write("src/app.txt", FIXED_APP);
  await probedDone(repo, probe);
  return { finish: await repo.commitAll(`fix the app in ${id}`), id };
}

export function removeFiles(repo: TestRepo, paths: readonly string[]): void {
  for (const path of paths) rmSync(join(repo.root, path));
}

function executable(path: string, body: string): void {
  writeFileSync(path, `${SHELL}\n${body}\n`);
  chmodSync(path, EXECUTABLE_MODE);
}

function logLines(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(LINE_BREAK)
    .filter((line) => line.length > 0);
}

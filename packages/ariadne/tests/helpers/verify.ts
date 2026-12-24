import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import type { StageEvidence, TaskRecord } from "../../src/domain/types";
import type { TaskVerification, VerifyReport } from "../../src/services/verify";
import { ari, expectOk, startedTask } from "./cli";
import type { TestRepo } from "./git-repo";
import { type ContractFields, contractText } from "./tasks";

export type Verified = { exitCode: number; report: VerifyReport };
export type FailedVerify = { exitCode: number; error: { _tag: string; message: string; hint: string } };
export type FinishedTask = { id: string; finish: string };
export type IgnoredSubmodule = { path: string; stageMove: () => Promise<void> };

export const CHECK = "test -f src/done.txt";
export const DONE_FILE = "src/done.txt";
export const LOCKED_FILE = "config/prod.json";
export const TAMPERED = '{"tampered":true}\n';
export const SCRIPT = "tools/tidy.sh";
export const CONTRACT_CHANGED =
  "the contract changed after the start or the last accepted change froze it; a done contract changes only when a person accepts a change of its checks, invariants or criteria with 'ari approve <id> --contract --reason <text>'";
export const SEED = { "config/prod.json": "{}\n", "docs/readme.md": "# Docs\n", "src/app.txt": "v1\n" };

const SHORT_COMMIT_LENGTH = 12;
const LINE_BREAK = "\n";

export function sourceTask(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { works: { run: CHECK } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    pack: "basic",
    scope: ["src/**"],
    title: "Finish the source",
    ...overrides,
  };
}

export function docsTask(overrides: Partial<ContractFields> = {}): ContractFields {
  return sourceTask({
    checks: { works: { run: "test -f docs/done.md" } },
    scope: ["docs/**"],
    title: "Write the docs",
    ...overrides,
  });
}

export function scriptTask(title: string): ContractFields {
  return sourceTask({ checks: { works: { run: `sh ${SCRIPT}` } }, scope: ["tools/**"], title });
}

export async function finishedTask(
  repo: TestRepo,
  fields: ContractFields,
  files: Record<string, string> = { [DONE_FILE]: "done\n" },
  strays: Record<string, string> = {},
): Promise<FinishedTask> {
  const id = await startedTask(repo, fields);
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await expectOk(repo, ["done"]);
  for (const [path, text] of Object.entries(strays)) repo.write(path, text);
  return { finish: await repo.commitAll(`finish ${id}`), id };
}

export async function finishedAround(
  repo: TestRepo,
  fields: ContractFields,
  between: (id: string) => Promise<void>,
  files: Record<string, string> = { [DONE_FILE]: "done\n" },
): Promise<FinishedTask> {
  const id = await startedTask(repo, fields);
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await expectOk(repo, ["done"]);
  await between(id);
  return { finish: await repo.commitAll(`finish ${id}`), id };
}

export async function verifyIn(repo: TestRepo, argv: readonly string[], cwd?: string): Promise<Verified> {
  const result = await ari(repo, ["verify", ...argv, "--json"], { cwd });
  if (result.stdout.length === 0) throw new Error(`ari verify ${argv.join(" ")} printed nothing: ${result.stderr}`);
  return { exitCode: result.exitCode, report: JSON.parse(result.stdout) as VerifyReport };
}

export async function verifyFailure(repo: TestRepo, argv: readonly string[], cwd?: string): Promise<FailedVerify> {
  const result = await ari(repo, ["verify", ...argv, "--json"], { cwd });
  const parsed = JSON.parse(result.stdout) as Partial<FailedVerify>;
  if (parsed.error === undefined) throw new Error(`ari verify ${argv.join(" ")} did not fail: ${result.stdout}`);
  return { error: parsed.error, exitCode: result.exitCode };
}

export function entryOf(report: VerifyReport, id: string): TaskVerification {
  const entry = report.tasks.find((task) => task.task === id);
  if (entry === undefined) throw new Error(`The report has no entry for ${id}: ${JSON.stringify(report)}`);
  return entry;
}

export function findingsOf(entry: TaskVerification): string[] {
  return [...entry.problems, ...entry.gates.flatMap((gate) => gate.details)];
}

export function short(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

export function changedAfterFinish(finish: string, fields: readonly string[]): string {
  return `the record changed after the task finished in ${short(finish)}: ${fields.join(", ")}; a done record changes only in notes, journalStats and knowledgeUsed`;
}

export function deletedProblem(id: string, commit: string): string {
  return `the record of done task ${id} was deleted in ${short(commit)}; a done task stays in .ari/tasks`;
}

export function reopenedProblem(id: string, finish: string, status: string): string {
  return `task ${id} was done at ${short(finish)} but is ${status} now; a done task is final`;
}

export function recordPath(id: string): string {
  return `.ari/tasks/${id}.json`;
}

export function contractPath(id: string): string {
  return `.ari/tasks/${id}.md`;
}

export function rewriteRecord(root: string, id: string, change: (record: TaskRecord) => void): void {
  const path = join(root, recordPath(id));
  const record = JSON.parse(readFileSync(path, "utf8")) as TaskRecord;
  change(record);
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
}

export function finalEvidence(record: TaskRecord): StageEvidence {
  const evidence = record.evidence.at(-1);
  if (evidence === undefined) throw new Error(`Record ${record.id} has no evidence`);
  return evidence;
}

export function forgeFinishedTask(root: string, id: string, fields: ContractFields, run = "true"): void {
  const forged = contractText({ ...fields, checks: { works: { run } }, scope: ["**"] });
  writeFileSync(join(root, contractPath(id)), forged);
  rewriteRecord(root, id, (record) => {
    record.contractHash = hashContract(forged);
    for (const entry of record.evidence) {
      for (const gate of entry.gates) for (const check of gate.checks) check.command = run;
    }
    const evidence = finalEvidence(record);
    evidence.at = "2026-12-01T00:00:00.000Z";
    evidence.treeHash = "0".repeat(40);
  });
}

export function counterLines(path: string): number {
  if (!existsSync(path)) return 0;
  return readFileSync(path, "utf8")
    .split(LINE_BREAK)
    .filter((line) => line.length > 0).length;
}

export function countingCheck(counter: string, then = CHECK): string {
  return `echo ran >> '${counter}' && ${then}`;
}

export async function withOrigin(repo: TestRepo): Promise<string> {
  const origin = join(repo.parent, "origin.git");
  await repo.gitIn(repo.parent, "init", "--quiet", "--bare", "--initial-branch", "main", origin);
  await repo.git("remote", "add", "origin", origin);
  await repo.git("push", "--quiet", "origin", "main");
  return origin;
}

export async function cloneOf(repo: TestRepo, name: string, ...options: string[]): Promise<string> {
  const clone = join(repo.parent, name);
  await repo.gitIn(repo.parent, "clone", "--quiet", ...options, `file://${repo.root}`, clone);
  await configureCommitter(repo, clone);
  return clone;
}

export async function configureCommitter(repo: TestRepo, root: string): Promise<void> {
  await repo.gitIn(root, "config", "user.name", "Ari Tester");
  await repo.gitIn(root, "config", "user.email", "ari@example.test");
  await repo.gitIn(root, "config", "commit.gpgsign", "false");
}

export async function ignoredSubmodule(repo: TestRepo, path = "lib"): Promise<IgnoredSubmodule> {
  const library = join(repo.parent, "library");
  mkdirSync(library);
  await repo.gitIn(library, "init", "--quiet");
  await configureCommitter(repo, library);
  await commitAllIn(repo, library, "one");
  await repo.git("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", library, path);
  await repo.git("config", "--file", ".gitmodules", `submodule.${path}.ignore`, "all");
  const checkout = join(repo.root, path);
  return {
    path,
    stageMove: async () => {
      await configureCommitter(repo, checkout);
      const moved = await commitAllIn(repo, checkout, "move");
      await repo.git("update-index", "--cacheinfo", `160000,${moved},${path}`);
    },
  };
}

export async function commitAllIn(repo: TestRepo, root: string, message: string): Promise<string> {
  await repo.gitIn(root, "add", "--all");
  await repo.gitIn(root, "commit", "--quiet", "--allow-empty", "--message", message);
  return repo.gitIn(root, "rev-parse", "HEAD");
}

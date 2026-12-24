import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import type { KnowledgeEntry, Task } from "../../src/domain/types";
import {
  appendJournal,
  CONTEXT_IDS_KEY,
  listKnowledge,
  stateDirectory,
  writeKnowledgeEntry,
} from "../../src/services/store";
import { addNote, completeStage, startTask } from "../../src/services/workflow";
import { type AriResult, CLI_ENTRY, cliEnv, exitCodeOf } from "../helpers/cli";
import { exitFrom } from "../helpers/errors";
import type { TestRepo } from "../helpers/git-repo";
import { AT, type ContractFields, clock, readyContract } from "../helpers/tasks";

export function ari(repo: TestRepo, ...argv: string[]): AriResult {
  const child = Bun.spawnSync([process.execPath, CLI_ENTRY, ...argv], {
    cwd: repo.root,
    env: cliEnv(repo),
    stdin: "ignore",
  });
  return { exitCode: exitCodeOf(child), stderr: child.stderr.toString(), stdout: child.stdout.toString() };
}

export function ariJson<T>(repo: TestRepo, ...argv: string[]): { exitCode: number; data: T; stderr: string } {
  const run = ari(repo, ...argv, "--json");
  return { data: JSON.parse(run.stdout) as T, exitCode: run.exitCode, stderr: run.stderr };
}

export function basicTask(title: string, overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { works: { run: "test -f src/done.txt" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    pack: "basic",
    scope: ["src/**"],
    title,
    ...overrides,
  };
}

export async function activeTask(repo: TestRepo, fields: ContractFields): Promise<string> {
  const id = await readyContract(repo, fields);
  await repo.commitAll(`ready ${id}`);
  await startTask(repo.root, id, { clock });
  return id;
}

export async function finishActive(repo: TestRepo, at: () => string = clock): Promise<Task> {
  const completion = await completeStage(repo.root, { clock: at });
  if (completion.outcome !== "done") throw new Error(`Expected the task to finish, got ${completion.outcome}`);
  return completion.task;
}

export function entry(fields: Partial<KnowledgeEntry> & Pick<KnowledgeEntry, "id" | "text">): KnowledgeEntry {
  return {
    created: "2026-11-01",
    kind: "fact",
    scope: [],
    sources: [],
    status: "active",
    supersededBy: null,
    supersedes: [],
    ...fields,
  };
}

export function addEntries(repo: TestRepo, ...entries: KnowledgeEntry[]): void {
  for (const item of entries) writeKnowledgeEntry(repo.root, item);
}

export function configure(repo: TestRepo, knowledge: Record<string, number | boolean>): void {
  repo.write(".ari/config.json", JSON.stringify({ knowledge }));
}

export function statuses(repo: TestRepo): [string, string, string | null][] {
  return listKnowledge(repo.root).map((item) => [item.id, item.status, item.supersededBy]);
}

export async function recordContextIds(repo: TestRepo, id: string, ids: string[]): Promise<void> {
  appendJournal(await stateDirectory(repo.root), {
    at: AT,
    detail: { [CONTEXT_IDS_KEY]: ids },
    task: id,
    type: "context",
  });
}

export async function doneTask(
  repo: TestRepo,
  title: string,
  file: string,
  used: string[] = [],
  at: () => string = clock,
): Promise<string> {
  const id = await activeTask(repo, basicTask(title, { checks: { works: { run: `test -f ${file}` } } }));
  if (used.length > 0) await recordContextIds(repo, id, used);
  repo.write(file, "done\n");
  await finishActive(repo, at);
  return id;
}

export async function doneReadingTask(
  repo: TestRepo,
  title: string,
  file: string,
  at: () => string = clock,
): Promise<string> {
  const id = await activeTask(repo, basicTask(title, { checks: { works: { run: `test -f ${file}` } } }));
  await recordContextIds(repo, id, []);
  repo.write(file, "done\n");
  await finishActive(repo, at);
  return id;
}

export async function rejected(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return exitFrom(() => {
      throw error;
    }).message;
  }
  throw new Error("Expected the call to fail");
}

export function ledgerIds(repo: TestRepo): string[] {
  const directory = join(repo.root, ".git", "ari", "sleep");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}

export function ledgerEntry(repo: TestRepo, id: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(repo.root, ".git", "ari", "sleep", `${id}.json`), "utf8"));
}

export function snapshotTree(...directories: string[]): Record<string, string> {
  const hashes: Record<string, string> = {};
  const visit = (path: string): void => {
    if (!existsSync(path)) return;
    if (!statSync(path).isDirectory()) {
      hashes[path] = sha256Hex(readFileSync(path));
      return;
    }
    for (const name of readdirSync(path)) visit(join(path, name));
  };
  for (const directory of directories) visit(directory);
  return hashes;
}

export function memoryTree(repo: TestRepo): Record<string, string> {
  return snapshotTree(join(repo.root, ".ari"), join(repo.root, ".git", "ari"));
}

export async function seedProposalFixture(repo: TestRepo): Promise<string> {
  addEntries(
    repo,
    entry({ id: "fact-a", sources: ["one"], text: "Bun installs are fast." }),
    entry({ id: "fact-b", sources: ["two"], text: "Bun installs are quick." }),
    entry({ id: "fact-c", text: "Stale fact." }),
    entry({ id: "rule", kind: "constraint", text: "Never publish by hand." }),
  );
  const task = await activeTask(repo, basicTask("Take notes"));
  await addNote(repo.root, "first note", { clock });
  await addNote(repo.root, "second note", { clock });
  repo.write("src/done.txt", "done\n");
  await finishActive(repo);
  return task;
}

export function writeProposal(repo: TestRepo, proposal: unknown, name = "proposal.json"): string {
  const path = join(repo.parent, name);
  writeFileSync(path, JSON.stringify(proposal));
  return path;
}

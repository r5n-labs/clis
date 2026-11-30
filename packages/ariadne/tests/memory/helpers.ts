import { join } from "node:path";
import type { KnowledgeEntry, Task } from "../../src/domain/types";
import { writeKnowledgeEntry } from "../../src/services/store";
import { completeStage, startTask } from "../../src/services/workflow";
import type { TestRepo } from "../helpers/git-repo";
import { type ContractFields, clock, readyContract } from "../helpers/tasks";

export type AriRun = { exitCode: number; stdout: string; stderr: string };

const CLI = join(import.meta.dir, "cli.ts");

export function ari(repo: TestRepo, ...argv: string[]): AriRun {
  const child = Bun.spawnSync(["bun", CLI, ...argv], { cwd: repo.root, env: repo.env, stdin: "ignore" });
  return { exitCode: child.exitCode, stderr: child.stderr.toString(), stdout: child.stdout.toString() };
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

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { KnowledgeEntry } from "../../src/domain/types";
import { writeKnowledgeEntry } from "../../src/services/store";
import { addEntries, entry } from "../memory/helpers";
import { ari, ariJson, expectOk, startedTask } from "./cli";
import type { TestRepo } from "./git-repo";
import { type ContractFields, contractText } from "./tasks";

export const ESC = "\u001b";
export const BEL = "\u0007";
export const RLO = "‮";
export const CR = "\r";
export const HIDDEN_TEXT = `${ESC}[31mred${BEL} and ${RLO}reversed`;
export const HIDDEN_LINE = `${ESC}[2Kwiped ${CR}over ${RLO}reversed`;
export const ESCAPES = { bel: "\\u0007", cr: "\\u000d", esc: "\\u001b", rlo: "\\u202e" };
export const IMPORTED_SOURCE = `claude-memory:${"ab".repeat(32)}`;
export const LOCAL_MARK = "(local: never copy into a committed file)";

export type Listed = { entries: KnowledgeEntry[] };
export type Searched = { query: string; matches: { entry: KnowledgeEntry; score: number }[] };
export type Snapshots = { entries: { id: string; task: string }[]; unreadable: unknown[] };

export function basicFields(title: string, overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
    pack: "basic",
    scope: ["src/**"],
    title,
    ...overrides,
  };
}

export function seedAllKinds(repo: TestRepo, task: string): KnowledgeEntry[] {
  const entries = [
    entry({ created: "2026-10-01", id: "fact-old", text: "Builds use bun." }),
    entry({ created: "2026-11-02", id: "fact-new", sources: [task], text: "Releases run from CI." }),
    entry({
      created: "2026-10-05",
      id: "pattern-retry",
      kind: "pattern",
      scope: ["src/**"],
      text: "Retry with backoff.",
    }),
    entry({ created: "2026-10-05", id: "gotcha-cache", kind: "gotcha", scope: ["docs/**"], text: "The cache lies." }),
    entry({
      created: "2026-10-03",
      id: "decision-store",
      kind: "decision",
      sources: [task],
      text: "Store records as JSON.",
    }),
    entry({
      created: "2026-10-04",
      id: "constraint-imported",
      kind: "constraint",
      scope: ["src/app/**"],
      sources: [IMPORTED_SOURCE],
      text: "Never publish by hand.",
    }),
    entry({
      created: "2026-10-02",
      id: "constraint-sync",
      kind: "constraint",
      text: "Profiles resolve synchronously.",
    }),
    entry({
      created: "2026-09-01",
      id: "fact-archived",
      sources: [task],
      status: "archived",
      text: "Builds once used make.",
    }),
    entry({
      created: "2026-09-02",
      id: "gotcha-archived",
      kind: "gotcha",
      status: "archived",
      text: "The old cache lied too.",
    }),
  ];
  addEntries(repo, ...entries);
  return entries;
}

export function writeEntry(
  repo: TestRepo,
  fields: Partial<KnowledgeEntry> & Pick<KnowledgeEntry, "id" | "text">,
): void {
  writeKnowledgeEntry(repo.root, entry(fields));
}

export async function listedIds(repo: TestRepo, args: readonly string[]): Promise<string[]> {
  return (await ariJson<Listed>(repo, ["memory", ...args])).entries.map((item) => item.id);
}

export async function searchedIds(repo: TestRepo, args: readonly string[]): Promise<string[]> {
  return (await ariJson<Searched>(repo, ["memory", "--search", ...args])).matches.map((match) => match.entry.id);
}

export async function stdoutOf(repo: TestRepo, args: readonly string[]): Promise<string> {
  const result = await expectOk(repo, args);
  return result.stdout.replace(/\n$/, "");
}

export async function doneTask(repo: TestRepo, title: string, notes: readonly string[] = []): Promise<string> {
  const id = await startedTask(repo, basicFields(title));
  for (const text of notes) await expectOk(repo, ["note", text]);
  await finishActive(repo);
  return id;
}

export async function finishActive(repo: TestRepo): Promise<void> {
  for (let stage = 0; stage < MAX_STAGES; stage++) {
    const result = await ariJson<{ outcome: string }>(repo, ["done"]);
    if (result.outcome === "done") {
      await repo.commitAll("finish");
      return;
    }
  }
  throw new Error("The task did not finish");
}

export async function blockActive(repo: TestRepo, id: string, question: string): Promise<void> {
  await expectOk(repo, ["task", id, "--block", question]);
}

export async function answer(repo: TestRepo, id: string, text: string): Promise<void> {
  const result = await ari(repo, ["approve", id, "--answer", text]);
  if (result.exitCode !== 0) throw new Error(`answering ${id} failed: ${result.stderr}`);
}

export function stateFiles(repo: TestRepo, ...paths: string[]): Record<string, string> {
  const files: Record<string, string> = {};
  const visit = (path: string): void => {
    if (!existsSync(path)) return;
    if (!statSync(path).isDirectory()) {
      files[path] = readFileSync(path, "utf8");
      return;
    }
    for (const name of readdirSync(path)) visit(join(path, name));
  };
  for (const path of paths) visit(join(repo.root, path));
  return files;
}

export function withoutRaw(text: string, characters: readonly string[] = [ESC, BEL, RLO, CR]): boolean {
  return characters.every((character) => !text.includes(character));
}

const MAX_STAGES = 6;

export type TaskFixture = { done: string; blocked: string; active: string; ready: string; draft: string };

export const TITLES = {
  active: "Active work",
  blocked: "Blocked work",
  done: `Done ${HIDDEN_LINE}`,
  draft: "Draft work",
  ready: "Ready work",
};

export async function seedTasks(repo: TestRepo): Promise<TaskFixture> {
  const done = await startedTask(repo, basicFields(TITLES.done));
  await expectOk(repo, ["note", `First ${HIDDEN_LINE}`]);
  await expectOk(repo, ["note", "Second note\nwith a further line"]);
  await finishActive(repo);
  const blocked = await readyTask(repo, TITLES.blocked);
  const linked = join(repo.parent, "blocked-worktree");
  await repo.git("worktree", "add", "--quiet", "-b", "blocked-work", linked);
  await inside(repo, linked, ["task", blocked, "--start"]);
  await inside(repo, linked, ["note", "Blocked note"]);
  await inside(repo, linked, ["task", blocked, "--block", `First question ${HIDDEN_LINE}?`]);
  await inside(repo, linked, ["approve", blocked, "--answer", `Yes, ${HIDDEN_LINE}`]);
  await inside(repo, linked, ["task", blocked, "--block", "Second question?"]);
  await repo.gitIn(linked, "add", "--all");
  await repo.gitIn(linked, "commit", "--quiet", "--message", "blocked");
  await repo.git("merge", "--quiet", "--ff-only", "blocked-work");
  const active = await startedTask(repo, basicFields(TITLES.active));
  await expectOk(repo, ["note", "Active note"]);
  await repo.commitAll("active");
  const ready = await readyTask(repo, TITLES.ready);
  const draft = (await ariJson<{ id: string }>(repo, ["task", "--new", TITLES.draft])).id;
  await repo.commitAll("draft");
  return { active, blocked, done, draft, ready };
}

export async function readyTask(repo: TestRepo, title: string): Promise<string> {
  const { contractPath, id } = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", title]);
  repo.write(contractPath, contractText(basicFields(title)));
  await repo.commitAll(`contract ${id}`);
  await expectOk(repo, ["task", id, "--ready"]);
  await repo.commitAll(`ready ${id}`);
  return id;
}

async function inside(repo: TestRepo, cwd: string, args: readonly string[]): Promise<void> {
  const result = await ari(repo, args, { cwd });
  if (result.exitCode !== 0) throw new Error(`ari ${args.join(" ")} exited ${result.exitCode}: ${result.stderr}`);
}

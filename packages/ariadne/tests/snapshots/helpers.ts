import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { ari, ariJson, startedTask } from "../helpers/cli";
import type { TestRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

export type Saved = {
  saved: boolean;
  id: string;
  task: string;
  pack: string;
  stage: string | null;
  status: string;
  artifacts: string[];
  context: { sha256: string; estimatedTokens: number; knowledge: string[] };
  pruned: string[];
  warnings: string[];
};
export type Restored = {
  snapshot: string;
  task: string;
  dryRun: boolean;
  written: { path: string; before: string | null; sha256: string }[];
  unchanged: string[];
  notRestored: { path: string; reason: string }[];
  ledger: string | null;
  notice: string | null;
  context: { sha256: string; estimatedTokens: number; knowledge: string[]; text: string };
};
type StoredFile = { sha256: string; encoding: string; content: string };
export type Entry = {
  id: string;
  at: string;
  kind: string;
  task: string;
  trigger: string;
  reason: string | null;
  pruned: string[];
  contract: { sha256: string; text: string };
  record: { pack: string; stage: number; stageName: string | null; status: string };
  artifacts: { path: string; file: StoredFile }[];
  notes: { at: string; text: string; promoted: boolean }[];
  context: { budget: number; estimatedTokens: number; knowledge: string[]; sha256: string; text: string };
  restores: string;
  written: { path: string; before: StoredFile | null; sha256: string }[];
};

export const TASK = "design-it";
export const DESIGN = `.ari/designs/${TASK}.md`;
export const WRITABLE = 0o755;
export const READ_ONLY = 0o555;

export function designText(version: string): string {
  return `# Design\n\n${version}\n\n${"The design says what the change does and why. ".repeat(6)}\n`;
}

export function sdlcFields(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { works: { run: "test -f src/done.txt" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    pack: "sdlc",
    scope: ["src/**"],
    title: "Design it",
    ...overrides,
  };
}

export async function startSdlc(repo: TestRepo, overrides: Partial<ContractFields> = {}): Promise<string> {
  return startedTask(repo, sdlcFields(overrides));
}

export async function save(repo: TestRepo, args: readonly string[] = []): Promise<Saved> {
  return ariJson<Saved>(repo, ["snapshot", ...args]);
}

export async function expectFailure(repo: TestRepo, args: readonly string[]): Promise<string> {
  const result = await ari(repo, args);
  if (result.exitCode === 0) throw new Error(`ari ${args.join(" ")} was expected to fail: ${result.stdout}`);
  return `${result.stderr}${result.stdout}`;
}

export function snapshotDirectory(repo: TestRepo): string {
  return join(repo.root, ".git", "ari", "snapshots");
}

export function snapshotIds(repo: TestRepo): string[] {
  const directory = snapshotDirectory(repo);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}

export function readEntry(repo: TestRepo, id: string): Entry {
  return JSON.parse(readFileSync(join(snapshotDirectory(repo), `${id}.json`), "utf8")) as Entry;
}

export function writeEntry(repo: TestRepo, id: string, entry: object): void {
  mkdirSync(snapshotDirectory(repo), { recursive: true });
  writeFileSync(join(snapshotDirectory(repo), `${id}.json`), `${JSON.stringify(entry, null, 2)}\n`);
}

export function tree(repo: TestRepo, ...paths: string[]): Record<string, string> {
  const hashes: Record<string, string> = {};
  const visit = (path: string): void => {
    if (!existsSync(path)) return;
    if (!statSync(path).isDirectory()) {
      hashes[path] = sha256Hex(readFileSync(path));
      return;
    }
    for (const name of readdirSync(path)) visit(join(path, name));
  };
  for (const path of paths) visit(join(repo.root, path));
  return hashes;
}

export function isRoot(): boolean {
  return process.getuid?.() === 0;
}

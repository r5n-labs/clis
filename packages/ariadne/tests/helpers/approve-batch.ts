import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { InboxDocument, ReportedDecision } from "../../src/commands/approve-render";
import type { TaskRecord } from "../../src/domain/types";
import type { InboxItem, InboxKind } from "../../src/services/approvals/items";
import { ACCEPT, COMMANDS } from "./approve-tasks";
import { type AriResult, ari, ariJson, ariWithoutTerminal, testPresence } from "./cli";
import type { TestRepo } from "./git-repo";
import { TEST_REASONS_VARIABLE, type TestPresence } from "./presence";
import { featureContract, featureDesign, featureTask } from "./run";

export type TwoTasks = { first: string; second: string; side: string };

export const FIRST_TITLE = "Add the first part";
export const SECOND_TITLE = "Add the second part";
export const FIRST_ANSWER = "Plain text";
export const SECOND_ANSWER = "Markdown";
export const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };

export async function listInbox(repo: TestRepo, env: Record<string, string> = {}): Promise<InboxDocument> {
  return ariJson<InboxDocument>(repo, ["approve"], { env });
}

export async function codeOf(repo: TestRepo, kind: InboxKind, task: string | null, env = {}): Promise<string> {
  const { items } = await listInbox(repo, env);
  const code = items.find((item) => item.kind === kind && item.task === task)?.code;
  if (code === undefined || code === null) throw new Error(`No ${kind} item of ${task} in ${JSON.stringify(items)}`);
  return code;
}

export async function propose(repo: TestRepo, id: string, ...args: readonly string[]): Promise<string> {
  const { code } = await ariJson<{ code: string | null }>(repo, ["propose", id, ...args]);
  if (code === null) throw new Error(`The proposal for ${id} has no code`);
  return code;
}

export async function twoBlockedTasks(
  repo: TestRepo,
  questions: readonly [string, string] = ["Which format?", "Which markup?"],
): Promise<TwoTasks> {
  const first = await featureTask(repo, featureContract({ title: FIRST_TITLE }));
  const second = await featureTask(repo, featureContract({ title: SECOND_TITLE }));
  await repo.commitAll("two ready tasks");
  const side = join(repo.parent, "side");
  await repo.git("worktree", "add", "--quiet", side, "-b", "side");
  await okIn(repo, repo.root, ["task", first, "--start"]);
  await okIn(repo, repo.root, ["task", first, "--block", questions[0]]);
  await okIn(repo, side, ["task", second, "--start"]);
  await okIn(repo, side, ["task", second, "--block", questions[1]]);
  return { first, second, side };
}

export async function answerAndStage(repo: TestRepo): Promise<TwoTasks & { codes: [string, string] }> {
  const first = await featureTask(repo, featureContract({ title: FIRST_TITLE }));
  const second = await featureTask(repo, featureContract({ title: SECOND_TITLE }));
  await repo.commitAll("two ready tasks");
  const side = join(repo.parent, "side");
  await repo.git("worktree", "add", "--quiet", side, "-b", "side");
  await okIn(repo, repo.root, ["task", first, "--start"]);
  await okIn(repo, repo.root, ["task", first, "--block", "Which format?"]);
  await okIn(repo, side, ["task", second, "--start"]);
  mkdirSync(join(side, ".ari", "designs"), { recursive: true });
  writeFileSync(join(side, ".ari", "designs", `${second}.md`), featureDesign());
  await ari(repo, ["done"], { cwd: side });
  const answer = await propose(repo, first, "--answer", FIRST_ANSWER);
  return { codes: [answer, await codeOf(repo, "stage", second)], first, second, side };
}

export async function proposedAnswers(repo: TestRepo): Promise<TwoTasks & { codes: [string, string] }> {
  const tasks = await twoBlockedTasks(repo);
  const first = await propose(repo, tasks.first, "--answer", FIRST_ANSWER);
  const second = await propose(repo, tasks.second, "--answer", SECOND_ANSWER);
  return { ...tasks, codes: [first, second] };
}

export async function waitingStage(repo: TestRepo): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  const done = await ari(repo, ["done", "--json"]);
  const { outcome } = JSON.parse(done.stdout) as { outcome: string };
  if (outcome !== "waiting") throw new Error(`The design stage of ${id} does not wait: ${done.stdout}`);
  return id;
}

export function widenScope(repo: TestRepo, id: string, added = '"docs/**"'): void {
  edit(join(repo.root, ".ari", "tasks", `${id}.md`), '"src/**"', `"src/**",${added}`);
}

export function edit(path: string, from: string, to: string): void {
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) throw new Error(`${path} does not contain ${from}`);
  writeFileSync(path, text.replaceAll(from, to));
}

export function untrustedCommands(repo: TestRepo): void {
  repo.write(".ari/config.json", COMMANDS);
}

export async function okIn(repo: TestRepo, cwd: string, args: readonly string[]): Promise<AriResult> {
  const result = await ari(repo, args, { cwd });
  if (result.exitCode !== 0) throw new Error(`ari ${args.join(" ")} exited ${result.exitCode}: ${result.stderr}`);
  return result;
}

export function reasonLog(repo: TestRepo): string {
  return join(repo.parent, "reasons.log");
}

export function askedReasons(repo: TestRepo): string[] {
  const log = reasonLog(repo);
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string);
}

export function touchId(repo: TestRepo, presence: TestPresence): Record<string, string> {
  return { ...testPresence(presence), [TEST_REASONS_VARIABLE]: reasonLog(repo) };
}

export async function acceptOverPipes(
  repo: TestRepo,
  codes: readonly string[],
  options: { env?: Record<string, string>; presence?: TestPresence; text?: boolean } = {},
): Promise<AriResult> {
  const { env = {}, presence = "accept", text = false } = options;
  return ariWithoutTerminal(repo, [...ACCEPT, codes.join(","), ...(text ? [] : ["--json"])], {
    env: { ...touchId(repo, presence), ...env },
    stdin: "",
  });
}

export function reported(result: AriResult): ReportedDecision[] {
  const document = JSON.parse(result.stdout) as { decisions?: ReportedDecision[] };
  if (document.decisions === undefined) throw new Error(`No report: ${result.stdout}`);
  return document.decisions;
}

export function recordIn(root: string, id: string): TaskRecord {
  return JSON.parse(readFileSync(join(root, ".ari", "tasks", `${id}.json`), "utf8")) as TaskRecord;
}

export function proposalFiles(repo: TestRepo): string {
  return join(repo.root, ".git", "ari", "proposals");
}

export function kindsOf(items: readonly InboxItem[]): string[] {
  return items.map(({ kind }) => kind);
}

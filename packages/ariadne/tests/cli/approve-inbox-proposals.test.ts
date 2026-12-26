import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accepting } from "../helpers/approve-tasks";
import { ari, ariJson, ariWithoutTerminal, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { featureContract, featureTask } from "../helpers/run";

type Item = {
  code: string | null;
  command: string | null;
  kind: string;
  task: string | null;
  worktree: string;
  source: string;
  acceptable: boolean;
  needs: string | null;
  reason: string | null;
  lines: string[];
  proposal: { author: string; proposedAt: string } | null;
};
type Proposed = { code: string | null; command: string | null };

const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const ANSWER = "Plain text";
const REASON = "The loader needs a second file";
const WIDER_SCOPE = '"src/**","docs/**"';

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function proposalsDirectory(): string {
  return join(repo.root, ".git", "ari", "proposals");
}

async function inbox(): Promise<{ items: Item[]; stderr: string }> {
  const result = await ari(repo, ["approve", "--json"]);
  expect(result.exitCode, result.stderr).toBe(0);
  return { items: (JSON.parse(result.stdout) as { items: Item[] }).items, stderr: result.stderr };
}

async function blockedTask(): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  await expectOk(repo, ["task", id, "--block", "Which format?"]);
  return id;
}

function widenScope(id: string): void {
  repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', WIDER_SCOPE));
}

async function proposeAnswer(id: string, answer = ANSWER): Promise<Proposed> {
  return ariJson<Proposed>(repo, ["propose", id, "--answer", answer]);
}

function touchRecord(id: string): void {
  const path = `.ari/tasks/${id}.json`;
  const record = JSON.parse(repo.read(path)) as { history: Array<Record<string, unknown>> };
  const last = record.history.at(-1) ?? {};
  const history = [...record.history, { ...last, at: new Date(Date.now() + 1000).toISOString() }];
  repo.write(path, `${JSON.stringify({ ...record, history }, null, 2)}\n`);
}

function plantProposal(name: string, content: string): string {
  mkdirSync(proposalsDirectory(), { recursive: true });
  const path = join(proposalsDirectory(), name);
  writeFileSync(path, content);
  return path;
}

function filesOf(directory: string): Array<[string, string, number]> {
  return readdirSync(directory)
    .sort()
    .map((name) => {
      const path = join(directory, name);
      return [name, readFileSync(path, "utf8"), statSync(path).mtimeMs];
    });
}

describe("the approvals inbox shows agent proposals", () => {
  test("an answer proposal fills the answer item, which needs no text and carries the proposal", async () => {
    const id = await blockedTask();
    const proposed = await proposeAnswer(id);

    const { items } = await inbox();

    expect(items).toEqual([
      {
        acceptable: true,
        code: proposed.code,
        command: accepting(proposed.code),
        kind: "answer",
        lines: ["question: Which format?", `answer: ${ANSWER}`, expect.stringMatching(/^proposed by agent at /)],
        needs: null,
        proposal: { author: "agent", proposedAt: expect.any(String) },
        reason: null,
        source: "proposal",
        stage: "design",
        task: id,
        worktree: repo.root,
      } as unknown as Item,
    ]);
    expect(proposed.code).toMatch(CODE);
  });

  test("the code changes with the proposed text and differs from the item without a proposal", async () => {
    const id = await blockedTask();
    const bare = (await inbox()).items[0]?.code;

    const first = await proposeAnswer(id);
    const second = await proposeAnswer(id, "Markdown");
    const again = await proposeAnswer(id);

    expect(new Set([bare, first.code, second.code]).size).toBe(3);
    expect(again.code).toBe(first.code);
  });

  test("a contract proposal fills the contract item with its reason and its base move", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    widenScope(id);
    const plain = await ariJson<Proposed>(repo, ["propose", id, "--contract", "--reason", REASON]);

    const moved = await ariJson<Proposed>(repo, ["propose", id, "--contract", "--reason", REASON, "--onto", "main"]);
    const { items } = await inbox();

    expect(moved.code).not.toBe(plain.code);
    expect(items).toEqual([
      expect.objectContaining({
        acceptable: true,
        code: moved.code,
        kind: "contract",
        lines: [
          expect.stringMatching(/^contract [0-9a-f]{12} -> [0-9a-f]{12}$/),
          `reason: ${REASON}`,
          "move the base to the merge base of HEAD and main",
          expect.stringMatching(/^proposed by agent at /),
        ],
        needs: null,
        source: "proposal",
      }),
    ]);
  });

  test("a contract proposal makes a contract item without a changed contract, also for a ready task", async () => {
    const active = await featureTask(repo, featureContract(), { start: true });
    await expectOk(repo, ["propose", active, "--contract", "--reason", REASON, "--onto", "main"]);

    const { items } = await inbox();

    expect(items).toEqual([expect.objectContaining({ acceptable: true, kind: "contract", task: active })]);
    expect(items[0]?.lines[0]).toBe(`reason: ${REASON}`);
  });

  test("a contract proposal for a ready task is listed from the proposal", async () => {
    const id = await featureTask(repo, featureContract());
    widenScope(id);
    await expectOk(repo, ["propose", id, "--contract", "--reason", REASON]);

    const { items } = await inbox();

    expect(items).toEqual([expect.objectContaining({ kind: "contract", source: "proposal", task: id })]);
  });

  test("a proposal is stale once the task changes, and is listed without a code", async () => {
    const id = await blockedTask();
    await proposeAnswer(id);
    touchRecord(id);

    const { items } = await inbox();

    expect(items).toEqual([
      expect.objectContaining({
        acceptable: false,
        code: null,
        kind: "answer",
        reason: expect.stringMatching(
          /^the proposal is stale: the task changed after agent proposed it at .+; propose again or withdraw it$/,
        ),
        source: "proposal",
      }),
    ]);
  });

  test("broken, foreign, misnamed and linked proposal files are skipped with one warning each", async () => {
    const id = await blockedTask();
    await proposeAnswer(id);
    const good = JSON.parse(readFileSync(join(proposalsDirectory(), `${id}.answer.json`), "utf8")) as Record<
      string,
      unknown
    >;
    const broken = plantProposal("a.answer.json", "{");
    const foreign = plantProposal("b.answer.json", JSON.stringify({ ...good, extra: true, task: "b" }));
    const version = plantProposal("c.answer.json", JSON.stringify({ ...good, task: "c", v: 2 }));
    const misnamed = plantProposal("d.contract.json", JSON.stringify({ ...good, task: "d" }));
    const linked = join(proposalsDirectory(), "e.answer.json");
    symlinkSync(join(proposalsDirectory(), `${id}.answer.json`), linked);

    const { items, stderr } = await inbox();

    expect(items).toEqual([
      expect.objectContaining({ acceptable: true, kind: "answer", source: "proposal", task: id }),
    ]);
    for (const path of [broken, foreign, version, misnamed, linked]) {
      expect(stderr).toContain(`Skipped the proposal file ${path}: `);
    }
    expect(stderr.match(/Skipped the proposal file/g)).toHaveLength(5);
  });

  test("a proposals directory that cannot be read is one warning, and the rest is listed", async () => {
    const id = await blockedTask();
    mkdirSync(join(repo.root, ".git", "ari"), { recursive: true });
    writeFileSync(proposalsDirectory(), "not a directory\n");

    const { items, stderr } = await inbox();

    expect(items).toEqual([expect.objectContaining({ acceptable: true, kind: "answer", source: "state", task: id })]);
    expect(stderr).toContain(`Skipped the proposals in ${proposalsDirectory()}: `);
  });

  test("a proposal for a task that no worktree holds is ignored", async () => {
    const id = await blockedTask();
    await proposeAnswer(id);
    const stored = readFileSync(join(proposalsDirectory(), `${id}.answer.json`), "utf8");
    plantProposal("ghost.answer.json", stored.replace(`"task": "${id}"`, '"task": "ghost"'));

    const { items, stderr } = await inbox();

    expect(items.map((item) => item.task)).toEqual([id]);
    expect(stderr).toBe("");
  });

  test("listing reads proposals and never writes, prunes or rewrites them", async () => {
    const id = await blockedTask();
    await proposeAnswer(id);
    touchRecord(id);
    plantProposal("broken.answer.json", "{");
    const before = filesOf(proposalsDirectory());

    await inbox();
    await ariWithoutTerminal(repo, ["approve"]);

    expect(filesOf(proposalsDirectory())).toEqual(before);
    expect(existsSync(join(repo.root, ".git", "ari", "locks", "proposals.lock"))).toBe(false);
  });
});

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { accepting } from "../helpers/approve-tasks";
import { type AriResult, ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { featureContract, featureTask } from "../helpers/run";
import { type ContractFields, contractText } from "../helpers/tasks";
import { contractPath, finishedTask, SEED, sourceTask } from "../helpers/verify";

type Proposed = {
  agentsMayStart: boolean;
  task: string;
  kind: string;
  worktree: string;
  code: string | null;
  command: string | null;
};
type Item = { kind: string; task: string | null; code: string | null; source: string; lines: string[] };
type Failure = { error: { _tag: string; message: string; hint: string } };
type HistoryEvent = { at: string; type: string; by?: string | null };

const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const PRIVATE_MODE = 0o600;
const PERMISSIONS = 0o777;
const MAX_REASON_BYTES = 4096;
const MAX_ENTRY_BYTES = 1200;
const ANSWER = "Plain text";
const REASON = "The loader needs a second file";
const GITHUB_TOKEN = ["gh", "p_", "A".repeat(36)].join("");
const WIDER_SCOPE = '"src/**","docs/**"';
const PROPOSAL_MAX_BYTES = 65_536;
const LOCAL_TEXT = "the billing worker retries every payment twice before it gives up";

const repo = perTestRepo(() => seededRepo({ ...SEED, "README.md": "# fixture\n" }));

function proposalsDirectory(): string {
  return join(repo.root, ".git", "ari", "proposals");
}

function proposalFile(id: string, kind: string): string {
  return join(proposalsDirectory(), `${id}.${kind}.json`);
}

function listed(directory: string): string[] {
  return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
}

function contents(directory: string): Array<[string, string]> {
  return listed(directory)
    .filter((name) => statSync(join(directory, name)).isFile())
    .map((name) => [name, readFileSync(join(directory, name), "utf8")]);
}

function state(): Record<string, unknown> {
  return {
    knowledge: contents(join(repo.root, ".ari", "knowledge")),
    local: contents(join(repo.root, ".git", "ari", "local")),
    records: contents(join(repo.root, ".ari", "tasks")),
    trust: contents(join(repo.parent, "home", ".ari", "trust")),
  };
}

function askedByRun(id: string): void {
  const path = `.ari/tasks/${id}.json`;
  const record = JSON.parse(repo.read(path)) as { history: HistoryEvent[] };
  const history = record.history.map((event) => (event.type === "blocked" ? { ...event, by: "ari run" } : event));
  repo.write(path, `${JSON.stringify({ ...record, history }, null, 2)}\n`);
}

async function blockedTask(): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  await expectOk(repo, ["task", id, "--block", "Which format?"]);
  return id;
}

async function inboxItems(): Promise<Item[]> {
  return (await ariJson<{ items: Item[] }>(repo, ["approve"])).items;
}

async function refused(args: readonly string[], tag: string, env?: Record<string, string>): Promise<Failure["error"]> {
  const before = state();
  const result = await ari(repo, [...args, "--json"], { env });
  expect(result.exitCode, result.stderr).toBe(1);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error._tag).toBe(tag);
  expect(listed(proposalsDirectory())).toEqual([]);
  expect(state()).toEqual(before);
  return error;
}

function failure(result: AriResult): Failure["error"] {
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("ari propose", () => {
  test("--answer stores an untrusted answer for a blocked task, writes nothing else and prints the inbox code", async () => {
    const id = await blockedTask();
    const record = JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as { history: HistoryEvent[] };
    const before = state();

    const proposed = await ariJson<Proposed>(repo, ["propose", id, "--answer", ` ${ANSWER} `]);
    const stored = JSON.parse(readFileSync(proposalFile(id, "answer"), "utf8")) as Record<string, unknown>;
    const items = await inboxItems();

    expect(proposed).toEqual({
      agentsMayStart: false,
      code: expect.stringMatching(CODE),
      command: accepting(proposed.code),
      kind: "answer",
      task: id,
      worktree: repo.root,
    });
    expect(Object.keys(stored).sort()).toEqual([
      "answer",
      "author",
      "basis",
      "kind",
      "proposedAt",
      "task",
      "v",
      "worktree",
    ]);
    expect(stored).toMatchObject({
      answer: ANSWER,
      author: "agent",
      basis: { historyLength: record.history.length, lastEventAt: record.history.at(-1)?.at },
      kind: "answer",
      task: id,
      v: 1,
      worktree: repo.root,
    });
    expect(statSync(proposalFile(id, "answer")).mode & PERMISSIONS).toBe(PRIVATE_MODE);
    expect(statSync(proposalsDirectory()).mode & PERMISSIONS).toBe(0o700);
    expect(listed(proposalsDirectory())).toEqual([`${id}.answer.json`]);
    expect(state()).toEqual(before);
    expect(items).toEqual([expect.objectContaining({ code: proposed.code, kind: "answer", source: "proposal" })]);
  });

  test("prints the one command for the person, and replaces an earlier proposal of the same kind", async () => {
    const id = await blockedTask();
    const first = await ariJson<Proposed>(repo, ["propose", id, "--answer", ANSWER]);

    const text = await ari(repo, ["propose", id, "--answer", "Markdown"]);
    const second = (await inboxItems())[0];

    expect(text.exitCode).toBe(0);
    expect(text.stdout).toBe(
      [
        `Proposed an answer for "${id}", which records nothing. Ask a person to look at it and confirm it with:`,
        `  ${accepting(second?.code)}`,
        "",
      ].join("\n"),
    );
    expect(second?.code).not.toBe(first.code);
    expect(JSON.parse(readFileSync(proposalFile(id, "answer"), "utf8"))).toMatchObject({ answer: "Markdown" });
    expect(listed(proposalsDirectory())).toEqual([`${id}.answer.json`]);
  });

  test("--contract --reason stores a reason for a changed contract, and --onto a base move of an active task", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', WIDER_SCOPE));

    const proposed = await ariJson<Proposed>(repo, ["propose", id, "--contract", "--reason", REASON, "--onto", "main"]);
    const stored = JSON.parse(readFileSync(proposalFile(id, "contract"), "utf8")) as Record<string, unknown>;
    const items = await inboxItems();

    expect(proposed).toMatchObject({ code: expect.stringMatching(CODE), kind: "contract", task: id });
    expect(stored).toMatchObject({ kind: "contract", onto: "main", reason: REASON });
    expect(stored).not.toHaveProperty("answer");
    expect(items).toEqual([expect.objectContaining({ code: proposed.code, kind: "contract", source: "proposal" })]);
  });

  test("records the author run inside an unattended run, which may propose", async () => {
    const id = await blockedTask();

    const proposed = await ariJson<Proposed>(repo, ["propose", id, "--answer", ANSWER], { env: { ARI_RUN: "run-1" } });

    expect(proposed.kind).toBe("answer");
    expect(JSON.parse(readFileSync(proposalFile(id, "answer"), "utf8"))).toMatchObject({ author: "run" });
  });

  test("takes the task from the linked worktree that holds it", async () => {
    const id = await featureTask(repo, featureContract());
    await repo.commitAll("ready");
    const side = join(repo.parent, "side");
    await repo.git("worktree", "add", "--quiet", side, "-b", "side");
    expect((await ari(repo, ["task", id, "--start"], { cwd: side })).exitCode).toBe(0);
    expect((await ari(repo, ["task", id, "--block", "Which side?"], { cwd: side })).exitCode).toBe(0);

    const proposed = await ariJson<Proposed>(repo, ["propose", id, "--answer", ANSWER]);

    expect(proposed).toMatchObject({ kind: "answer", task: id, worktree: side });
    expect(JSON.parse(readFileSync(proposalFile(id, "answer"), "utf8"))).toMatchObject({ worktree: side });
  });

  test("--withdraw removes every proposal of the task and says when there was none", async () => {
    const id = await blockedTask();
    repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', WIDER_SCOPE));
    await expectOk(repo, ["propose", id, "--answer", ANSWER]);
    await expectOk(repo, ["propose", id, "--contract", "--reason", REASON]);

    const withdrawn = await ariJson<{ task: string; withdrawn: string[] }>(repo, ["propose", id, "--withdraw"]);
    const again = await ari(repo, ["propose", id, "--withdraw"]);

    expect(withdrawn).toEqual({ task: id, withdrawn: ["answer", "contract"] });
    expect(listed(proposalsDirectory())).toEqual([]);
    expect(again.stdout).toBe(`No proposal of "${id}" was waiting\n`);
    expect((await inboxItems()).map((item) => [item.kind, item.source])).toEqual([
      ["contract", "state"],
      ["answer", "state"],
    ]);
  });
});

describe("what ari propose refuses before it writes", () => {
  test.each([
    ["no mode", ["propose", "x"], "ari propose needs a mode"],
    ["no id", ["propose", "--answer", "A"], "ari propose needs a task id"],
    ["two modes", ["propose", "x", "--answer", "A", "--contract"], "--answer and --contract exclude each other"],
    ["--withdraw with a mode", ["propose", "x", "--contract", "--withdraw"], "--contract and --withdraw exclude"],
    ["an empty answer", ["propose", "x", "--answer", " "], "--answer needs a non-empty text"],
    ["--contract without --reason", ["propose", "x", "--contract"], "--contract needs --reason"],
    ["--reason without --contract", ["propose", "x", "--reason", "R"], "--reason applies only with --contract"],
    ["--onto without --contract", ["propose", "x", "--onto", "main"], "--onto applies only with --contract"],
    ["an empty --onto", ["propose", "x", "--contract", "--reason", "R", "--onto", " "], "--onto must not be empty"],
  ])("%s is a usage error with a hint", async (_name, args, message) => {
    const result = await ari(repo, [...args, "--json"]);

    expect(result.exitCode).toBe(2);
    expect(failure(result).message).toContain(message);
    expect(failure(result).hint.length).toBeGreaterThan(0);
  });

  test("an answer to a task that is not blocked is ProposalNotApplicable", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });

    const error = await refused(["propose", id, "--answer", ANSWER], "ProposalNotApplicable");

    expect(error.message).toBe(`Cannot resolve task "${id}": it is active, not blocked`);
  });

  test("--onto for a ready task is ProposalNotApplicable, and an unknown ref fails", async () => {
    const ready = await featureTask(repo, featureContract());
    const error = await refused(
      ["propose", ready, "--contract", "--reason", REASON, "--onto", "main"],
      "ProposalNotApplicable",
    );
    expect(error.message).toContain(`Cannot move the base of task "${ready}": it is ready`);

    await expectOk(repo, ["task", ready, "--start"]);
    const unknown = await ari(repo, [
      "propose",
      ready,
      "--contract",
      "--reason",
      REASON,
      "--onto",
      "no-such-ref",
      "--json",
    ]);
    expect(unknown.exitCode).toBe(1);
    expect(listed(proposalsDirectory())).toEqual([]);
  });

  test("a done task takes a proposal only for a change that a person may still accept", async () => {
    const { id } = await finishedTask(repo, sourceTask());
    const change = (fields: Partial<ContractFields>): void =>
      repo.write(contractPath(id), contractText(sourceTask(fields)));
    const propose = ["propose", id, "--contract", "--reason", REASON];

    const unchanged = await refused(propose, "ProposalNotApplicable");
    change({ scope: ["src/**", "docs/**"] });
    const widened = await refused(propose, "ProposalNotApplicable");
    change({ checks: { works: { run: "test -s src/done.txt" } } });
    const proposed = await ariJson<Proposed>(repo, propose);

    expect(unchanged.message).toContain("there is no change to accept");
    expect(widened.message).toContain("may alter only its checks, invariants and criteria");
    expect(proposed).toEqual({
      agentsMayStart: false,
      code: expect.stringMatching(CODE),
      command: accepting(proposed.code),
      kind: "contract",
      task: id,
      worktree: repo.root,
    });
  });

  test("an answer longer than knowledge.maxEntryBytes and a reason longer than 4096 bytes are ProposalTooLong", async () => {
    const id = await blockedTask();

    const answer = await refused(["propose", id, "--answer", "a".repeat(MAX_ENTRY_BYTES + 1)], "ProposalTooLong");
    const reason = await refused(
      ["propose", id, "--contract", "--reason", "r".repeat(MAX_REASON_BYTES + 1)],
      "ProposalTooLong",
    );

    expect(answer.message).toBe(
      `The answer is ${MAX_ENTRY_BYTES + 1} bytes, but a proposal holds at most ${MAX_ENTRY_BYTES}`,
    );
    expect(reason.message).toBe(
      `The reason is ${MAX_REASON_BYTES + 1} bytes, but a proposal holds at most ${MAX_REASON_BYTES}`,
    );
  });

  test("a long answer to a question that ari run asked is not limited by knowledge.maxEntryBytes", async () => {
    const id = await blockedTask();
    askedByRun(id);

    const proposed = await ariJson<Proposed>(repo, ["propose", id, "--answer", "a".repeat(MAX_ENTRY_BYTES + 1)]);

    expect(proposed.code).toMatch(CODE);
  });

  test("an answer whose proposal file the inbox could not read is ProposalTooLong, and keeps the earlier one", async () => {
    const id = await blockedTask();
    askedByRun(id);
    await expectOk(repo, ["propose", id, "--answer", ANSWER]);
    const earlier = readFileSync(proposalFile(id, "answer"), "utf8");
    const before = state();

    const result = await ari(repo, ["propose", id, "--answer", "a".repeat(PROPOSAL_MAX_BYTES), "--json"]);

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({ _tag: "ProposalTooLong" });
    expect(failure(result).message).toMatch(
      /^The proposal file would be \d+ bytes, but the inbox reads at most 65536$/,
    );
    expect(readFileSync(proposalFile(id, "answer"), "utf8")).toBe(earlier);
    expect(state()).toEqual(before);
  });

  test("an answer or a reason that repeats local knowledge is LocalCopyRefused", async () => {
    const id = await blockedTask();
    await expectOk(repo, ["note", "--local", LOCAL_TEXT]);

    const answer = await refused(["propose", id, "--answer", `Because ${LOCAL_TEXT}`], "LocalCopyRefused");
    await refused(["propose", id, "--contract", "--reason", `Because ${LOCAL_TEXT}`], "LocalCopyRefused");

    expect(answer.message).toMatch(/^The answer repeats the local entry /);
  });

  test("a task that cannot be read in its holder is reported with the inbox's warning, not as missing", async () => {
    const id = await blockedTask();
    repo.write(`.ari/tasks/${id}.md`, "---\ntitle: [\n---\n");

    const result = await ari(repo, ["propose", id, "--answer", ANSWER, "--json"]);

    expect(result.exitCode).toBe(1);
    expect(failure(result).message).toBe(`Task "${id}" was not found in any worktree that ari could read`);
    expect(result.stderr).toContain(`Task "${id}" in ${repo.root} cannot be listed: `);
    expect(listed(proposalsDirectory())).toEqual([]);
  });

  test("private data and an unknown task are refused", async () => {
    const id = await blockedTask();

    await refused(["propose", id, "--answer", `Use ${GITHUB_TOKEN}`], "PrivateDataRefused");
    const missing = await ari(repo, ["propose", "no-such-task", "--answer", ANSWER, "--json"]);

    expect(missing.exitCode).toBe(1);
    expect(failure(missing).message).toBe('Task "no-such-task" does not exist in any worktree');
    expect(listed(proposalsDirectory())).toEqual([]);
  });

  test("a task id that is not one is refused before anything is read", async () => {
    const result = await ari(repo, ["propose", "Not_An_Id", "--withdraw", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(failure(result).message).toBe('"Not_An_Id" is not a task id');
    rmSync(proposalsDirectory(), { force: true, recursive: true });
  });
});

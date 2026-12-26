import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { edit, proposalFiles, propose, proposedAnswers, twoBlockedTasks } from "../helpers/approve-batch";
import { accepting } from "../helpers/approve-tasks";
import { type AriResult, ari, ariWithoutTerminal, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { RLO } from "../helpers/memory-browser";
import { featureContract, featureDesign, featureTask } from "../helpers/run";

type Item = {
  code: string | null;
  command: string | null;
  kind: string;
  task: string | null;
  stage: string | null;
  worktree: string;
  source: string;
  acceptable: boolean;
  needs: string | null;
  reason: string | null;
  lines: string[];
  proposal: unknown;
};
type Inbox = { command: string | null; items: Item[] };
type Failure = { error: { _tag: string } };

const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const ITEM_KEYS = [
  "acceptable",
  "code",
  "command",
  "kind",
  "lines",
  "needs",
  "proposal",
  "reason",
  "source",
  "stage",
  "task",
  "worktree",
];
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const COMMANDS = JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } });
const OTHER_COMMANDS = JSON.stringify({ agents: { builder: { command: ["false", "{prompt}"] } } });
const QUESTION = "Which format?";
const HIDDEN_QUESTION = `Which colour \u001b[31mred\u001b[0m?${RLO}\nSay it plainly`;
const ESCAPED_QUESTION = "question: Which colour \\u001b[31mred\\u001b[0m?\\u202e\n          Say it plainly";
const WIDER_SCOPE = '"src/**","docs/**"';
const DONE_RULE = "an accepted change may alter only its checks, invariants and criteria";
const BASIC_CONTRACT = [
  "---",
  'title: "Add the feature"',
  'pack: "basic"',
  'scope: ["src/**"]',
  "criteria:",
  '  - { id: "AC-1", text: "The feature file exists", checks: [feature] }',
  "checks:",
  '  feature: { run: "test -f src/feature.txt" }',
  "---",
  "Add the feature.",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function inbox(options: { cwd?: string; env?: Record<string, string> } = {}): Promise<Inbox> {
  const result = await ari(repo, ["approve", "--json"], options);
  expect(result.exitCode, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Inbox;
}

function listed(directory: string): string[] {
  return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
}

function snapshot(): Record<string, unknown> {
  const tasks = join(repo.root, ".ari", "tasks");
  return {
    ari: listed(join(repo.root, ".git", "ari")),
    knowledge: listed(join(repo.root, ".ari", "knowledge")),
    records: listed(tasks).map((name) => [name, readFileSync(join(tasks, name), "utf8")]),
    trust: listed(join(repo.parent, "home", ".ari", "trust")),
  };
}

async function blockedTask(question = QUESTION): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  await expectOk(repo, ["task", id, "--block", question]);
  return id;
}

async function waitingTask(): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  const done = await ari(repo, ["done", "--json"]);
  expect(JSON.parse(done.stdout)).toMatchObject({ outcome: "waiting", stage: "design" });
  return id;
}

async function doneTask(): Promise<string> {
  const created = await ari(repo, ["task", "--new", "Add the feature", "--pack", "basic", "--json"]);
  const { contractPath, id } = JSON.parse(created.stdout) as { contractPath: string; id: string };
  repo.write(contractPath, BASIC_CONTRACT);
  await repo.commitAll("contract");
  await expectOk(repo, ["task", id, "--ready"]);
  await expectOk(repo, ["task", id, "--start"]);
  repo.write("src/feature.txt", "done\n");
  await expectOk(repo, ["done"]);
  return id;
}

function widenScope(id: string): void {
  repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', WIDER_SCOPE));
}

async function linkedWorktree(name: string, branch: string): Promise<string> {
  const path = join(repo.parent, name);
  await repo.git("worktree", "add", "--quiet", path, "-b", branch);
  return path;
}

async function expectSideOk(side: string, args: readonly string[]): Promise<void> {
  const result = await ari(repo, args, { cwd: side });
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(0);
}

function failure(result: AriResult): Failure["error"] {
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("bare ari approve lists the decisions that wait for a person", () => {
  test("says that nothing waits when nothing does, in text and as JSON", async () => {
    const text = await ariWithoutTerminal(repo, ["approve"]);

    expect(text).toMatchObject({ exitCode: 0, stdout: "Nothing waits for a person.\n" });
    expect(await inbox()).toEqual({ command: null, items: [] });
  });

  test("lists a blocked task's question as an answer item with every key", async () => {
    const id = await blockedTask();

    const { items } = await inbox();

    expect(items).toHaveLength(1);
    expect(Object.keys(items[0] ?? {}).sort()).toEqual(ITEM_KEYS);
    expect(items[0]).toMatchObject({
      acceptable: true,
      kind: "answer",
      lines: [`question: ${QUESTION}`],
      needs: "answer",
      proposal: null,
      reason: null,
      source: "state",
      stage: "design",
      task: id,
      worktree: repo.root,
    });
    expect(items[0]?.code).toMatch(CODE);
  });

  test("lists a stage that waits for a person with the approver's name", async () => {
    const id = await waitingTask();

    const { items } = await inbox();

    expect(items).toEqual([
      expect.objectContaining({
        acceptable: true,
        kind: "stage",
        lines: ["approve stage design as Ari Tester"],
        needs: null,
        stage: "design",
        task: id,
      }),
    ]);
    expect(items[0]?.code).toMatch(CODE);
  });

  test("lists a changed contract that needs a reason, and asks for it before a waiting stage's approval", async () => {
    const id = await waitingTask();
    widenScope(id);

    const { items } = await inbox();

    expect(items.map((item) => [item.kind, item.needs, item.acceptable])).toEqual([
      ["contract", "reason", true],
      ["stage", null, true],
    ]);
    expect(items[0]?.lines).toEqual([expect.stringMatching(/^contract [0-9a-f]{12} -> [0-9a-f]{12}$/)]);
    expect(items[1]?.lines).toEqual([
      "approve stage design as Ari Tester",
      "accept the changed contract first: an approval needs the frozen contract and gates",
    ]);
  });

  test("lists untrusted commands once per hash, first, and none while ARI_TRUST_CONFIG=1", async () => {
    const id = await blockedTask();
    widenScope(id);
    repo.write(".ari/config.json", COMMANDS);

    const untrusted = await inbox({ env: UNTRUSTED });
    const environment = await inbox();

    expect(untrusted.items.map((item) => [item.kind, item.task])).toEqual([
      ["config", null],
      ["contract", id],
      ["answer", id],
    ]);
    expect(untrusted.items[0]).toMatchObject({
      acceptable: true,
      lines: [
        "no commands are trusted for this repository",
        "agents.builder.command: true {prompt}",
        "  environment: the base set of variables only",
        `used in ${repo.root}`,
      ],
      needs: null,
      stage: null,
      worktree: repo.root,
    });
    expect(environment.items.map((item) => item.kind)).toEqual(["contract", "answer"]);
  });

  test("writes nothing, needs no terminal and reads no stdin", async () => {
    await waitingTask();
    repo.write(".ari/config.json", COMMANDS);
    const before = snapshot();

    const piped = await ariWithoutTerminal(repo, ["approve", "--json"], { env: UNTRUSTED, stdin: "y\n" });
    const text = await ariWithoutTerminal(repo, ["approve"], { env: UNTRUSTED });

    expect(piped.exitCode).toBe(0);
    expect((JSON.parse(piped.stdout) as Inbox).items.map((item) => item.kind)).toEqual(["config", "stage"]);
    expect(text.exitCode).toBe(0);
    expect(snapshot()).toEqual(before);
  });

  test("refuses inside an unattended run with InsideRun", async () => {
    await blockedTask();

    const result = await ariWithoutTerminal(repo, ["approve", "--json"], { env: { ARI_RUN: "run-1" } });

    expect(result.exitCode).toBe(1);
    expect(failure(result)._tag).toBe("InsideRun");
  });

  test("prints code, kind, task, stage and worktree, escapes hidden characters and says how an item without a text gets one", async () => {
    const id = await blockedTask(HIDDEN_QUESTION);
    const [item] = (await inbox()).items;

    const text = await ariWithoutTerminal(repo, ["approve"]);

    expect(item?.lines).toEqual([`question: ${HIDDEN_QUESTION}`]);
    expect(text.stdout).toBe(
      [
        "1 decision waits for a person:",
        `  ${item?.code} answer ${id} at stage design in ${repo.root}`,
        `      ${ESCAPED_QUESTION}`,
        `      needs an answer: 'ari approve' asks for it at a terminal, or an agent files one with 'ari propose ${id} --answer <text>'`,
        "",
      ].join("\n"),
    );
    expect(item?.command).toBeNull();
    expect(text.stdout).not.toContain("--accept");
  });
});

describe("the command that records a listed item", () => {
  test("stands under each complete item, and one for all of them ends the list", async () => {
    const { codes } = await proposedAnswers(repo);

    const document = await inbox();
    const text = await ariWithoutTerminal(repo, ["approve"]);

    expect(document.items.map((item) => item.command)).toEqual(codes.map((code) => accepting(code)));
    expect(document.command).toBe(accepting(...codes));
    for (const code of codes) expect(text.stdout).toContain(`\n      record it with: ${accepting(code)}\n`);
    expect(text.stdout).toEndWith(`\nRecord all 2 with: ${accepting(...codes)}\n`);
  });

  test("leaves out what lacks a text or cannot be decided", async () => {
    const { first, second } = await twoBlockedTasks(repo);
    const code = await propose(repo, first, "--answer", "Plain text");
    const partial = await inbox();
    const text = await ariWithoutTerminal(repo, ["approve"]);
    edit(join(proposalFiles(repo), `${first}.answer.json`), '"historyLength": ', '"historyLength": 9');
    const none = await inbox();

    expect(partial.items.map((item) => [item.task, item.command])).toEqual([
      [first, accepting(code)],
      [second, null],
    ]);
    expect(partial.command).toBe(accepting(code));
    expect(text.stdout).not.toContain("Record all");
    expect(none.items.map((item) => item.command)).toEqual([null, null]);
    expect(none.command).toBeNull();
  });

  test("names the changed contract with the stage that waits for it, and nothing while the reason is missing", async () => {
    const id = await waitingTask();
    widenScope(id);
    const incomplete = await inbox();
    const contract = await propose(repo, id, "--contract", "--reason", "Widen the scope");

    const { command, items } = await inbox();

    expect(incomplete.items.map((item) => item.command)).toEqual([null, null]);
    expect(incomplete.command).toBeNull();
    expect(items.map((item) => item.command)).toEqual([accepting(contract), accepting(contract, items[1]?.code)]);
    expect(command).toBe(accepting(contract, items[1]?.code));
  });
});

describe("the codes", () => {
  test("stay the same while nothing changes and change with what the decision would hold", async () => {
    const answered = await blockedTask();
    const first = await inbox();
    expect(await inbox()).toEqual(first);
    const record = JSON.parse(repo.read(`.ari/tasks/${answered}.json`)) as { question: string };
    repo.write(`.ari/tasks/${answered}.json`, JSON.stringify({ ...record, question: "Which other format?" }));
    const asked = await inbox();

    expect(asked.items[0]?.code).toMatch(CODE);
    expect(asked.items[0]?.code).not.toBe(first.items[0]?.code);
  });

  test("change with the contract text, the working tree of a waiting stage and the commands", async () => {
    const id = await waitingTask();
    widenScope(id);
    repo.write(".ari/config.json", COMMANDS);
    const before = await inbox({ env: UNTRUSTED });

    repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace(WIDER_SCOPE, `${WIDER_SCOPE},"lib/**"`));
    repo.write("src/feature.txt", "changed\n");
    repo.write(".ari/config.json", OTHER_COMMANDS);
    const after = await inbox({ env: UNTRUSTED });

    expect(after.items.map((item) => item.kind)).toEqual(["config", "contract", "stage"]);
    for (const [index, item] of after.items.entries()) {
      expect(item.code).toMatch(CODE);
      expect(item.code, item.kind).not.toBe(before.items[index]?.code ?? null);
    }
  });

  test("a done task's contract item follows the rule of an accepted change after the finish", async () => {
    const id = await doneTask();
    const finished = repo.read(`.ari/tasks/${id}.md`);
    expect(await inbox()).toEqual({ command: null, items: [] });

    repo.write(`.ari/tasks/${id}.md`, finished.replace("test -f src/feature.txt", "test -s src/feature.txt"));
    const acceptable = await inbox();
    widenScope(id);
    const refused = await inbox();
    const text = await ariWithoutTerminal(repo, ["approve"]);

    expect(acceptable.items).toEqual([
      expect.objectContaining({ acceptable: true, kind: "contract", needs: "reason", reason: null, task: id }),
    ]);
    expect(acceptable.items[0]?.code).toMatch(CODE);
    expect(refused.items).toEqual([
      expect.objectContaining({ acceptable: false, code: null, kind: "contract", needs: "reason", task: id }),
    ]);
    expect(refused.items[0]?.reason).toBe(`Task "${id}" is done, so ${DONE_RULE}, but this one also changes scope`);
    expect(text.stdout).toStartWith("Nothing waits for a person; 1 cannot be decided as it is:\n");
    expect(text.stdout).toContain(`  -------- contract ${id} in ${repo.root}`);
    expect(text.stdout).toContain(`      refused: Task "${id}" is done, so ${DONE_RULE}`);
  });
});

describe("the worktrees of the repository", () => {
  test("a linked worktree's pointer holds the task, also when the main checkout's copy is active", async () => {
    const id = await featureTask(repo, featureContract());
    await repo.commitAll("ready");
    await expectOk(repo, ["task", id, "--start"]);
    await repo.commitAll("started");
    rmSync(join(repo.root, ".git", "ari", "active.json"));
    const side = await linkedWorktree("side", "side");
    await expectSideOk(side, ["task", id, "--start"]);
    await expectSideOk(side, ["task", id, "--block", "Which side format?"]);

    const fromMain = await inbox();
    const fromSide = await inbox({ cwd: side });

    expect(fromMain.items.map((item) => [item.kind, item.task, item.worktree])).toEqual([["answer", id, side]]);
    expect(fromMain.items[0]?.lines).toEqual(["question: Which side format?"]);
    expect(fromSide).toEqual(fromMain);
  });

  test("a stale pointer on a ready copy holds nothing, and a copy without a pointer is listed", async () => {
    const id = await featureTask(repo, featureContract());
    const ready = await repo.commitAll("ready");
    await expectOk(repo, ["task", id, "--start"]);
    await repo.commitAll("started");
    const side = await linkedWorktree("side", "side");
    await repo.git("checkout", ready, "--", `.ari/tasks/${id}.json`);
    await expectSideOk(side, ["task", id, "--block", QUESTION]);

    const { items } = await inbox();

    expect(existsSync(join(repo.root, ".git", "ari", "active.json"))).toBe(true);
    expect(items.map((item) => [item.kind, item.task, item.worktree])).toEqual([["answer", id, side]]);
  });

  test("a pointer on a record that cannot be read holds the task with a warning", async () => {
    const id = await featureTask(repo, featureContract());
    await repo.commitAll("ready");
    const side = await linkedWorktree("side", "side");
    await expectOk(repo, ["task", id, "--start"]);
    await expectOk(repo, ["task", id, "--block", QUESTION]);
    rmSync(join(repo.root, ".git", "ari", "active.json"));
    const pointer = (await repo.gitIn(side, "rev-parse", "--path-format=absolute", "--git-path", "ari")).trim();
    mkdirSync(pointer, { recursive: true });
    writeFileSync(join(pointer, "active.json"), JSON.stringify({ since: "2026-12-22T10:00:00.000Z", task: id }));
    writeFileSync(join(side, ".ari", "tasks", `${id}.json`), "{");

    const result = await ari(repo, ["approve", "--json"]);

    expect(result.exitCode).toBe(0);
    expect((JSON.parse(result.stdout) as Inbox).items).toEqual([]);
    expect(result.stderr).toContain(`Task "${id}" is held by the worktree at ${side}, where it cannot be read`);
  });

  test("skips a worktree without .ari and an ari-base-* worktree silently, and warns about unreadable ones", async () => {
    await blockedTask();
    await repo.commitAll("blocked");
    const bare = await linkedWorktree("bare", "bare");
    rmSync(join(bare, ".ari"), { force: true, recursive: true });
    const base = await linkedWorktree("ari-base-copy", "base");
    writeFileSync(join(base, ".ari", "config.json"), COMMANDS);
    const broken = await linkedWorktree("broken", "broken");
    writeFileSync(join(broken, ".ari", "config.json"), "{");
    const packed = await linkedWorktree("packed", "packed");
    mkdirSync(join(packed, ".ari", "packs"), { recursive: true });
    writeFileSync(join(packed, ".ari", "packs", "odd.yaml"), "name: [\n");

    const result = await ari(repo, ["approve", "--json"], { env: UNTRUSTED });
    const items = (JSON.parse(result.stdout) as Inbox).items;

    expect(result.exitCode).toBe(0);
    expect(items.map((item) => [item.kind, item.worktree])).toEqual([["answer", repo.root]]);
    expect(result.stderr).toContain(`Skipped the worktree at ${broken}: `);
    expect(result.stderr).toContain(`Skipped the worktree at ${packed}: `);
    expect(result.stderr).not.toContain(bare);
    expect(result.stderr).not.toContain(base);
  });

  test("names a blocked task whose contract no longer parses, and keeps a contract item when its pack is unknown", async () => {
    const broken = await blockedTask();
    repo.write(`.ari/tasks/${broken}.md`, "---\ntitle: [\n---\n");
    const result = await ari(repo, ["approve", "--json"]);

    expect((JSON.parse(result.stdout) as Inbox).items).toEqual([]);
    expect(result.stderr).toContain(`Task "${broken}" in ${repo.root} cannot be listed: `);
  });

  test("keeps the contract item of an active task whose edited contract names an unknown pack", async () => {
    const id = await waitingTask();
    repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('pack: "feature"', 'pack: "missing"'));

    const { items } = await inbox();

    expect(items).toEqual([expect.objectContaining({ acceptable: true, kind: "contract", stage: null, task: id })]);
  });
});

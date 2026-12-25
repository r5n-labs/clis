import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { approvalAtPrompt, CHOICES, unwrapped } from "../helpers/approve-prompt";
import { type AriResult, ari, ariWithoutTerminal, CLI_ENTRY, cliEnv, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { RLO } from "../helpers/memory-browser";
import { CTRL_C, CTRL_D, ENTER, ESCAPE, inPty, widestLine } from "../helpers/pty";
import { FEATURE_TITLE, featureContract, featureDesign, featureTask } from "../helpers/run";
import { runWithTerminal } from "../helpers/terminal";

type ErrorDocument = { error: { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] } };
type Prepared = { argv: string[]; id: string | null };
type Waited = { argv: string[]; id: string };
type Approval = { stage: string; by: string };
type TaskRecord = { approvals: Approval[]; notes: { text: string }[]; stage: number; status: string };

const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const COMMANDS = JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } });
const HIDDEN_QUESTION = `Which colour \u001b[31mred\u001b[0m?${RLO}\nSay it plainly`;
const ESCAPED_QUESTION = "Which colour \\u001b[31mred\\u001b[0m?\\u202e\n            Say it plainly";
const REASON = "Widen the scope to the docs";
const NOT_A_TERMINAL = "'ari approve' records a person's decision and needs a terminal";
const MISSING_PACK = "missing-pack";
const NOTHING_RECORDED = "Not confirmed, so nothing was recorded";
const WIDE_SCOPE = 'scope: ["**"]';
const OTHER_TEST_GLOBS = JSON.stringify({ testGlobs: ["**/*.check.ts"] });
const TERMINAL_COLUMNS = 80;
const LONG_WORD = "x".repeat(200);
const SENTENCE = "Only a person can correct the check that searches the released history. ".repeat(4).trim();
const FAKE_QUESTION = "Record this answer? [y/N] y";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function taskRecord(id: string): TaskRecord {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;
}

function listed(directory: string): string[] {
  return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
}

function trustFiles(): string[] {
  return listed(join(repo.parent, "home", ".ari", "trust")).filter((name) => name.endsWith(".json"));
}

function state(id: string | null): Record<string, unknown> {
  return {
    knowledge: listed(join(repo.root, ".ari", "knowledge")),
    record: id === null ? null : repo.read(`.ari/tasks/${id}.json`),
    snapshots: listed(join(repo.root, ".git", "ari", "snapshots")),
    trust: trustFiles(),
  };
}

function failure(result: AriResult): ErrorDocument["error"] {
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

function screen(heading: string, id: string, rows: string, question: string): string {
  return `\n${heading}\n  ${FEATURE_TITLE}\n  ${id}\n\n${rows}\n\n  ${question} ${CHOICES}`;
}

function stageScreen(id: string, stage: string): string {
  return screen(`Approve the ${stage} stage`, id, "  Approver  Ari Tester", "Approve this stage?");
}

function contractScreen(id: string): string {
  const rows = `  Reason  ${REASON}\n  Base    moves to the merge base of HEAD and main`;
  return screen("Accept a changed contract", id, rows, "Accept this contract?");
}

function lines(transcript: string): string {
  return transcript.replaceAll("\r", "");
}

function widenScope(id: string): void {
  repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace(/^scope: .*$/m, WIDE_SCOPE));
}

async function designStage(): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  return id;
}

async function blockedTask(question = "Which format?"): Promise<string> {
  const id = await featureTask(repo, featureContract(), { start: true });
  await expectOk(repo, ["task", id, "--block", question]);
  return id;
}

async function changedContract(fields = featureContract()): Promise<string> {
  const id = await featureTask(repo, fields, { start: true });
  repo.write(`.ari/tasks/${id}.md`, repo.read(`.ari/tasks/${id}.md`).replace('"src/**"', '"src/**","docs/**"'));
  return id;
}

async function trustedCommands(): Promise<void> {
  repo.write(".ari/config.json", COMMANDS);
  await expectOk(repo, ["approve", "--config", "--yes"]);
  expect(trustFiles()).toHaveLength(2);
}

async function implementStage(): Promise<string> {
  const id = await designStage();
  await expectOk(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
  repo.write("src/feature.txt", "done\n");
  expect(taskRecord(id).stage).toBe(1);
  return id;
}

const MODES: [string, () => Promise<Prepared>][] = [
  ["a stage approval", async () => designStage().then((id) => ({ argv: ["approve", id], id }))],
  ["an answer", async () => blockedTask().then((id) => ({ argv: ["approve", id, "--answer", "Plain"], id }))],
  [
    "an accepted contract",
    async () => changedContract().then((id) => ({ argv: ["approve", id, "--contract", "--reason", REASON], id })),
  ],
  ["a revoke", async () => trustedCommands().then(() => ({ argv: ["approve", "--config", "--revoke"], id: null }))],
];

const approving = async (): Promise<Waited> => designStage().then((id) => ({ argv: ["approve", id], id }));
const answering = async (): Promise<Waited> =>
  blockedTask().then((id) => ({ argv: ["approve", id, "--answer", "Plain"], id }));
const accepting = async (fields = featureContract(), onto: string[] = []): Promise<Waited> =>
  changedContract(fields).then((id) => ({ argv: ["approve", id, "--contract", "--reason", REASON, ...onto], id }));

const WAITED_CHANGES: [string, () => Promise<Waited>, (id: string) => unknown, string][] = [
  [
    "a stage approval whose design is rewritten",
    approving,
    (id) => repo.write(`.ari/designs/${id}.md`, `${featureDesign()}\nWritten while the prompt waited\n`),
    "an artifact of its stage changed",
  ],
  [
    "a stage approval whose working tree changes",
    approving,
    () => repo.write("src/late.txt", "late\n"),
    "the working tree changed",
  ],
  ["an answer whose contract is widened", answering, widenScope, "its contract changed"],
  ["an accepted contract that is widened again", () => accepting(), widenScope, "its contract changed"],
  [
    "an accepted contract whose gates change",
    () => accepting(),
    () => repo.write(".ari/config.json", OTHER_TEST_GLOBS),
    "its gates changed",
  ],
  [
    "an accepted contract whose locked file changes",
    () => accepting(featureContract({ lock: ["README.md"] })),
    () => repo.write("README.md", "# changed\n"),
    "a locked file changed",
  ],
  [
    "an accepted contract whose new base moves",
    () => accepting(featureContract(), ["--onto", "main"]),
    () => repo.commitAll("committed while the prompt waited"),
    "the commit its base would move to changed",
  ],
];

describe("ari approve without a terminal", () => {
  test.each(MODES)("refuses %s with ApproveNeedsTerminal and changes nothing", async (_name, prepare) => {
    const { argv, id } = await prepare();
    const before = state(id);
    const piped = await ariWithoutTerminal(repo, [...argv, "--json"], {
      env: { ARI_TRUST_CONFIG: "1", CI: "true" },
      stdin: "y",
    });
    const inputOnly = await runWithTerminal(repo, [...argv, "--json"], { stdin: true, stdout: false });
    const outputOnly = await runWithTerminal(repo, [...argv, "--json"], { stdin: false, stdout: true });

    for (const result of [piped, inputOnly, outputOnly]) {
      expect(result.exitCode).toBe(1);
      expect(failure(result)).toMatchObject({ _tag: "ApproveNeedsTerminal", exitCode: 1 });
      expect(failure(result).message).toContain(NOT_A_TERMINAL);
      expect(result.stderr).not.toContain(CHOICES);
    }
    expect(failure(piped).hint).toContain("in a terminal and answers y when asked");
    expect(state(id)).toEqual(before);
  });

  test("refuses an agent that unsets ARI_RUN inside an unattended run, and the stage keeps waiting", async () => {
    const id = await designStage();
    const env = { ...cliEnv(repo), ARI_RUN: "run-1" };
    const before = state(id);

    const direct = await runProcess([process.execPath, CLI_ENTRY, "approve", id, "--json"], { cwd: repo.root, env });
    const script = `env -u ARI_RUN "${process.execPath}" "${CLI_ENTRY}" approve ${id} --json`;
    const unset = await runProcess(["sh", "-c", script], { cwd: repo.root, env, stdin: "y" });

    expect(failure(direct)._tag).toBe("InsideRun");
    expect(unset.exitCode).toBe(1);
    expect(failure(unset)._tag).toBe("ApproveNeedsTerminal");
    expect(state(id)).toEqual(before);
    const done = await runProcess([process.execPath, CLI_ENTRY, "done", "--json"], { cwd: repo.root, env });
    expect(JSON.parse(done.stdout)).toMatchObject({ outcome: "waiting", stage: "design" });
    expect(taskRecord(id).approvals).toEqual([]);
  });

  test.each(MODES)(
    "refuses %s inside an unattended run with InsideRun first, also on a terminal",
    async (_, prepare) => {
      const { argv, id } = await prepare();
      const before = state(id);

      const result = await ari(repo, [...argv, "--json"], { env: { ARI_RUN: "run-1" } });

      expect(result.exitCode).toBe(1);
      expect(failure(result)._tag).toBe("InsideRun");
      expect(state(id)).toEqual(before);
    },
  );

  test.each([
    [["approve"]],
    [["approve", "x", "--contract"]],
    [["approve", "--revoke"]],
    [["approve", "--config", "--yes", "--revoke"]],
    [["approve", "x", "--answer", " "]],
  ])("keeps the usage error of %p before the terminal check", async (argv) => {
    const result = await ariWithoutTerminal(repo, [...argv, "--json"]);

    expect(result.exitCode).toBe(2);
    expect(failure(result)._tag).not.toBe("ApproveNeedsTerminal");
  });

  test("--config --yes trusts without a terminal and asks nothing, and --config only shows the commands", async () => {
    repo.write(".ari/config.json", COMMANDS);

    const shown = await ariWithoutTerminal(repo, ["approve", "--config"], { env: UNTRUSTED });
    expect(shown.exitCode).toBe(1);
    expect(shown.stdout).toContain("agents.builder.command: true {prompt}");
    expect(shown.stderr).not.toContain(CHOICES);
    expect(trustFiles()).toEqual([]);

    const granted = await ariWithoutTerminal(repo, ["approve", "--config", "--yes", "--json"], { env: UNTRUSTED });
    expect(granted.exitCode).toBe(0);
    expect(JSON.parse(granted.stdout)).toMatchObject({ action: "trusted", state: "trusted" });
    expect(granted.stderr).not.toContain(CHOICES);
  });
});

describe("ari approve on a terminal", () => {
  test.each([["y"], ["Y"]])("approves the stage that it names after one key press of %s", async (key) => {
    const id = await designStage();

    const run = await inPty(repo, ["approve", id], [{ keys: [key], shown: CHOICES }]);

    expect(run.exitCode).toBe(0);
    expect(lines(run.transcript)).toContain(
      `${stageScreen(id, "design")}${key}\n✓ Stage design approved as Ari Tester\n`,
    );
    expect(taskRecord(id).approvals).toEqual([expect.objectContaining({ by: "Ari Tester", stage: "design" })]);
  });

  test.each([
    ["n", ["n"]],
    ["N", ["N"]],
    ["Enter", [ENTER]],
    ["Escape", [ESCAPE]],
    ["Ctrl-C", [CTRL_C]],
    ["Ctrl-D", [CTRL_D]],
    ["another key", ["x"]],
    ["the task id", ["approve-the-thing", ENTER]],
  ])("records nothing and exits 0 for %s", async (_name, keys) => {
    const id = await designStage();
    const before = state(id);

    const run = await inPty(repo, ["approve", id], [{ keys, shown: CHOICES }]);

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain(NOTHING_RECORDED);
    expect(run.transcript).not.toContain("✓");
    expect(state(id)).toEqual(before);
  });

  test("ignores a y that was pressed before the question was shown", async () => {
    const id = await designStage();
    const before = state(id);

    const run = await inPty(
      repo,
      ["approve", id],
      [
        { keys: ["y"], shown: "" },
        { keys: ["n"], shown: CHOICES },
      ],
    );

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain(`${CHOICES}n`);
    expect(run.transcript).toContain(NOTHING_RECORDED);
    expect(state(id)).toEqual(before);
  });

  test.each([
    ["SIGHUP", 129],
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)("restores the terminal mode and records nothing when %s ends the wait", async (signal, exitCode) => {
    const id = await designStage();
    const before = state(id);

    const run = await inPty(repo, ["approve", id], [{ keys: [], shown: CHOICES, signal }]);

    expect(run).toMatchObject({ exitCode, modeKept: true });
    expect(state(id)).toEqual(before);
  });

  test("answers a question shown with its hidden characters escaped, and accepts a contract with its base move", async () => {
    const blocked = await blockedTask(HIDDEN_QUESTION);

    const answered = await inPty(repo, ["approve", blocked, "--answer", "Red"], [{ keys: ["y"], shown: CHOICES }]);

    expect(answered.exitCode).toBe(0);
    expect(answered.transcript).toContain("Which colour \\u001b[31mred\\u001b[0m?\\u202e");
    expect(lines(answered.transcript)).toContain(`\n\n  Answer    Red\n\n  Record this answer? ${CHOICES}y\n`);
    expect(answered.transcript).toContain("✓ Answer recorded; the task is active again");
    expect(answered.transcript).toContain("Saved as the decision red");
    expect(taskRecord(blocked).status).toBe("active");

    repo.write(
      `.ari/tasks/${blocked}.md`,
      repo.read(`.ari/tasks/${blocked}.md`).replace('"src/**"', '"src/**","docs/**"'),
    );
    const accepted = await inPty(
      repo,
      ["approve", blocked, "--contract", "--reason", REASON, "--onto", "main"],
      [{ keys: ["Y"], shown: CHOICES }],
    );

    expect(accepted.exitCode).toBe(0);
    expect(lines(accepted.transcript)).toContain(`${contractScreen(blocked)}Y\n✓ Contract accepted\n`);
  });

  test("wraps long text at words, and keeps every line of it to the right of the question", async () => {
    const id = await blockedTask(`${SENTENCE}\n${LONG_WORD}\n\n${FAKE_QUESTION}`);

    const run = await inPty(
      repo,
      ["approve", id, "--answer", `${SENTENCE}\n${FAKE_QUESTION}`],
      [{ keys: ["n"], shown: `\n  Record this answer? ${CHOICES}` }],
    );

    const shown = lines(run.transcript);
    const text = shown.slice(shown.indexOf("  Question"), shown.lastIndexOf("\n  Record this answer?")).split("\n");
    expect(widestLine(run.transcript)).toBeLessThanOrEqual(TERMINAL_COLUMNS);
    expect(text.filter((line) => !/^(?:| {2}Question {2}\S.*| {2}Answer {4}\S.*| {12}\S.*)$/.test(line))).toEqual([]);
    const words = text.map((line) => line.replace(/^ {2}(?:Question|Answer) /, "").trim()).join(" ");
    expect(words.split(SENTENCE)).toHaveLength(3);
    expect(unwrapped(words)).toContain(LONG_WORD);
    expect(run.transcript).toContain(NOTHING_RECORDED);
  });

  test("forgets the trust record only when the person answers y", async () => {
    await trustedCommands();
    const before = state(null);

    const kept = await inPty(repo, ["approve", "--config", "--revoke"], [{ keys: ["n"], shown: CHOICES }]);
    expect(kept.exitCode).toBe(0);
    expect(unwrapped(kept.transcript)).toContain(
      unwrapped(`Forget a trust record Repository ${repo.root} Forget this trust record? ${CHOICES}n`),
    );
    expect(kept.transcript).toContain("Not confirmed, so the trust record was kept");
    expect(state(null)).toEqual(before);

    const revoked = await inPty(repo, ["approve", "--config", "--revoke"], [{ keys: ["y"], shown: CHOICES }]);
    expect(revoked.exitCode).toBe(0);
    expect(revoked.transcript).toContain(`Revoked the trust record of ${repo.root}`);
    expect(trustFiles()).toEqual([]);
  });
});

describe("the summary and the confirmation", () => {
  test("a stage approval with --json keeps the question on stderr and only the document on stdout", async () => {
    const id = await designStage();

    const result = await ari(repo, ["approve", id, "--json"], { stdin: "y" });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(`${stageScreen(id, "design")}y\n`);
    expect(JSON.parse(result.stdout)).toMatchObject({ by: "Ari Tester", id, stage: "design" });
  });

  test("an answer shows the question with hidden characters escaped and the answer", async () => {
    const id = await blockedTask(HIDDEN_QUESTION);

    const result = await ari(repo, ["approve", id, "--answer", "Red\u001b[2J", "--json"], { stdin: "Y" });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(
      `${screen("Answer a blocked task", id, `  Question  ${ESCAPED_QUESTION}\n\n  Answer    Red\\u001b[2J`, "Record this answer?")}Y\n`,
    );
    expect(JSON.parse(result.stdout)).toMatchObject({ id, status: "active" });
  });

  test("an accepted contract shows the reason and the base move", async () => {
    const id = await changedContract();

    const result = await ari(repo, ["approve", id, "--contract", "--reason", REASON, "--onto", "main", "--json"], {
      stdin: "y",
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(`${contractScreen(id)}y\n`);
    expect(JSON.parse(result.stdout)).toMatchObject({ id, reason: REASON, status: "active" });
  });

  test("a revoke names the root and keeps the document on stdout", async () => {
    await trustedCommands();

    const result = await ari(repo, ["approve", "--config", "--revoke", "--json"], { stdin: "y" });

    expect(result.exitCode).toBe(0);
    expect(unwrapped(result.stderr)).toBe(
      unwrapped(`Forget a trust record Repository ${repo.root} Forget this trust record? ${CHOICES}y`),
    );
    expect(JSON.parse(result.stdout)).toEqual({
      action: "revoked",
      environment: true,
      repository: join(repo.root, ".git"),
      root: repo.root,
    });
  });

  test.each([
    ["n", "n", "n"],
    ["N", "N", "N"],
    ["an empty line", "\n", ""],
    ["the end of input", "", ""],
    ["a pasted yes", "yes", ""],
    ["y with Enter in one read", "y\n", ""],
    ["the task id", "approve-the-thing\n", ""],
  ])("cancels with exit 0 for %s and records nothing", async (_name, typed, echoed) => {
    const id = await designStage();
    const before = state(id);

    const result = await ari(repo, ["approve", id, "--json"], { stdin: typed });

    expect(result.exitCode).toBe(0);
    expect(failure(result)).toMatchObject({ _tag: "Cancel", causes: [], exitCode: 0, message: NOTHING_RECORDED });
    expect(result.stderr).toBe(`${stageScreen(id, "design")}${echoed}\n${NOTHING_RECORDED}\n`);
    expect(state(id)).toEqual(before);
  });

  test("a revoke that is not confirmed keeps the trust record", async () => {
    await trustedCommands();
    const before = state(null);

    const result = await ari(repo, ["approve", "--config", "--revoke", "--json"], { stdin: "revoke\n" });

    expect(result.exitCode).toBe(0);
    expect(failure(result)).toMatchObject({
      _tag: "Cancel",
      exitCode: 0,
      message: "Not confirmed, so the trust record was kept",
    });
    expect(state(null)).toEqual(before);
  });

  test("a decision that the task's status rules out fails before the prompt", async () => {
    const ready = await featureTask(repo, featureContract());
    const active = await featureTask(repo, featureContract({ title: "Another thing" }), { start: true });

    const approval = await ari(repo, ["approve", ready, "--json"], { stdin: "" });
    const answer = await ari(repo, ["approve", active, "--answer", "Yes", "--json"], { stdin: "" });

    expect(failure(approval).message).toBe(`Cannot approve task "${ready}": it is ready, not active`);
    expect(failure(answer).message).toBe(`Cannot resolve task "${active}": it is active, not blocked`);
    expect(`${approval.stderr}${answer.stderr}`).not.toContain(CHOICES);
  });

  test("an answer to a blocked task whose contract names an unknown pack is still recorded", async () => {
    const id = await blockedTask();
    repo.write(
      `.ari/tasks/${id}.md`,
      repo.read(`.ari/tasks/${id}.md`).replace('pack: "feature"', `pack: "${MISSING_PACK}"`),
    );

    const result = await ari(repo, ["approve", id, "--answer", "Plain text", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(taskRecord(id).status).toBe("active");
  });
});

describe("changes while the prompt waits", () => {
  test("a stage that ari done advanced meanwhile is not approved", async () => {
    const id = await implementStage();
    const waiting = await approvalAtPrompt(repo, ["approve", id, "--json"]);
    expect(waiting.shown).toBe(stageScreen(id, "implement"));

    await expectOk(repo, ["done"]);
    expect(taskRecord(id).stage).toBe(2);
    const result = await waiting.type("y");

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApproveTaskChanged",
      hint: `Look at the task with 'ari task ${id}', then run the command again`,
      message: `Task "${id}" changed while the confirmation waited (it is now at another stage), so nothing was recorded`,
    });
    expect(taskRecord(id).approvals.map((approval) => approval.stage)).toEqual(["design"]);
  });

  test("an answer to a question that was answered and asked again meanwhile is not recorded", async () => {
    const id = await blockedTask("First question?");
    const waiting = await approvalAtPrompt(repo, ["approve", id, "--answer", "Yes", "--json"]);
    expect(waiting.shown).toContain("First question?");

    await expectOk(repo, ["approve", id, "--answer", "Another answer"]);
    await expectOk(repo, ["task", id, "--block", "Second question?"]);
    const knowledge = listed(join(repo.root, ".ari", "knowledge"));
    const result = await waiting.type("y");

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApproveTaskChanged",
      message: `Task "${id}" changed while the confirmation waited (it was asked another question), so nothing was recorded`,
    });
    expect(taskRecord(id)).toMatchObject({ status: "blocked" });
    expect(taskRecord(id).notes.map((note) => note.text)).toEqual(["Another answer"]);
    expect(listed(join(repo.root, ".ari", "knowledge"))).toEqual(knowledge);
  });

  test.each(WAITED_CHANGES)("%s is not recorded", async (_name, prepare, change, what) => {
    const { argv, id } = await prepare();
    const before = state(id);
    const waiting = await approvalAtPrompt(repo, [...argv, "--json"]);

    await change(id);
    const result = await waiting.type("y");

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toMatchObject({
      _tag: "ApproveTaskChanged",
      message: `Task "${id}" changed while the confirmation waited (${what}), so nothing was recorded`,
    });
    expect(state(id)).toEqual(before);
  });
});

describe("what the command reads before the prompt", () => {
  test("a stage approval does not read the active pointer, which the recording does not need", async () => {
    const id = await designStage();
    repo.write(".git/ari/active.json", "{");

    const result = await ari(repo, ["approve", id, "--json"]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(`${stageScreen(id, "design")}y\n`);
    expect(taskRecord(id).approvals).toEqual([expect.objectContaining({ by: "Ari Tester", stage: "design" })]);
  });
});

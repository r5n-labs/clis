import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { approvalAtPrompt, REVOKE_PROMPT, TASK_PROMPT } from "../helpers/approve-prompt";
import { type AriResult, ari, ariWithoutTerminal, CLI_ENTRY, cliEnv, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { RLO } from "../helpers/memory-browser";
import { CTRL_D, ENTER, inPty } from "../helpers/pty";
import { featureContract, featureDesign, featureTask } from "../helpers/run";
import { runWithTerminal } from "../helpers/terminal";

type ErrorDocument = { error: { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] } };
type Prepared = { argv: string[]; id: string | null };
type Waited = { argv: string[]; id: string };
type Approval = { stage: string; by: string };
type TaskRecord = { approvals: Approval[]; notes: { text: string }[]; stage: number; status: string };

const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const COMMANDS = JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } });
const HIDDEN_QUESTION = `Which colour \u001b[31mred\u001b[0m?${RLO}\nSay it plainly`;
const ESCAPED_QUESTION = "Which colour \\u001b[31mred\\u001b[0m?\\u202e\n    Say it plainly";
const REASON = "Widen the scope to the docs";
const NOT_A_TERMINAL = "'ari approve' records a person's decision and needs a terminal";
const MISSING_PACK = "missing-pack";
const CONTROL_ECHO = "^D";
const WIDE_SCOPE = 'scope: ["**"]';
const OTHER_TEST_GLOBS = JSON.stringify({ testGlobs: ["**/*.check.ts"] });

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function taskRecord(id: string): TaskRecord {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as TaskRecord;
}

function listed(directory: string): string[] {
  return existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [];
}

function state(id: string | null): Record<string, unknown> {
  return {
    knowledge: listed(join(repo.root, ".ari", "knowledge")),
    record: id === null ? null : repo.read(`.ari/tasks/${id}.json`),
    snapshots: listed(join(repo.root, ".git", "ari", "snapshots")),
    trust: listed(join(repo.parent, "home", ".ari", "trust")),
  };
}

function failure(result: AriResult): ErrorDocument["error"] {
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

function typedOn(promptLine: string): string {
  return promptLine.slice(TASK_PROMPT.length).replaceAll(CONTROL_ECHO, "").replaceAll("\b", "").replaceAll("\r", "");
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
  expect(listed(join(repo.parent, "home", ".ari", "trust"))).toHaveLength(1);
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
    const typed = `${id ?? "revoke"}\n`;

    const piped = await ariWithoutTerminal(repo, [...argv, "--json"], {
      env: { ARI_TRUST_CONFIG: "1", CI: "true" },
      stdin: typed,
    });
    const inputOnly = await runWithTerminal(repo, [...argv, "--json"], { stdin: true, stdout: false });
    const outputOnly = await runWithTerminal(repo, [...argv, "--json"], { stdin: false, stdout: true });

    for (const result of [piped, inputOnly, outputOnly]) {
      expect(result.exitCode).toBe(1);
      expect(failure(result)).toMatchObject({ _tag: "ApproveNeedsTerminal", exitCode: 1 });
      expect(failure(result).message).toContain(NOT_A_TERMINAL);
      expect(result.stderr).not.toContain("to confirm");
    }
    expect(failure(piped).hint).toContain(id === null ? "types revoke when asked" : "types the task id when asked");
    expect(state(id)).toEqual(before);
  });

  test("refuses an agent that unsets ARI_RUN inside an unattended run, and the stage keeps waiting", async () => {
    const id = await designStage();
    const env = { ...cliEnv(repo), ARI_RUN: "run-1" };
    const before = state(id);

    const direct = await runProcess([process.execPath, CLI_ENTRY, "approve", id, "--json"], { cwd: repo.root, env });
    const script = `env -u ARI_RUN "${process.execPath}" "${CLI_ENTRY}" approve ${id} --json`;
    const unset = await runProcess(["sh", "-c", script], { cwd: repo.root, env, stdin: `${id}\n` });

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
    expect(shown.stderr).not.toContain("to confirm");
    expect(listed(join(repo.parent, "home", ".ari", "trust"))).toEqual([]);

    const granted = await ariWithoutTerminal(repo, ["approve", "--config", "--yes", "--json"], { env: UNTRUSTED });
    expect(granted.exitCode).toBe(0);
    expect(JSON.parse(granted.stdout)).toMatchObject({ action: "trusted", state: "trusted" });
    expect(granted.stderr).not.toContain("to confirm");
  });
});

describe("ari approve on a terminal", () => {
  test("approves the stage that it names once the person types the task id", async () => {
    const id = await designStage();

    const run = await inPty(repo, ["approve", id], [{ keys: [id, ENTER], plain: true, prompt: TASK_PROMPT }]);

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain(`Approve stage design of "${id}" as Ari Tester.`);
    expect(run.transcript).toContain(`Approved stage design of "${id}" as Ari Tester`);
    expect(taskRecord(id).approvals).toEqual([expect.objectContaining({ by: "Ari Tester", stage: "design" })]);
  });

  test.each([
    ["another id", ["some-other-task", ENTER], "The typed text is not"],
    ["an empty line", [ENTER], "The typed text is not"],
    ["the end of input", [CTRL_D], "The input ended before"],
  ])("records nothing for %s", async (_name, keys, message) => {
    const id = await designStage();
    const before = state(id);

    const run = await inPty(repo, ["approve", id], [{ keys, plain: true, prompt: TASK_PROMPT }]);

    expect(run.exitCode).toBe(1);
    expect(run.transcript).toContain(`${message} "${id}"`);
    expect(run.transcript).toContain("so nothing was recorded");
    expect(state(id)).toEqual(before);
    const promptLine = run.transcript.split("\n").find((line) => line.startsWith(TASK_PROMPT)) ?? "";
    expect(typedOn(promptLine)).toBe(keys.filter((key) => key !== ENTER && key !== CTRL_D).join(""));
  });

  test("answers a question shown with its hidden characters escaped, and accepts a contract with its base move", async () => {
    const blocked = await blockedTask(HIDDEN_QUESTION);

    const answered = await inPty(
      repo,
      ["approve", blocked, "--answer", "Red"],
      [{ keys: [blocked, ENTER], plain: true, prompt: TASK_PROMPT }],
    );

    expect(answered.exitCode).toBe(0);
    expect(answered.transcript).toContain("Which colour \\u001b[31mred\\u001b[0m?\\u202e");
    expect(answered.transcript).toContain("with: Red");
    expect(taskRecord(blocked).status).toBe("active");

    repo.write(
      `.ari/tasks/${blocked}.md`,
      repo.read(`.ari/tasks/${blocked}.md`).replace('"src/**"', '"src/**","docs/**"'),
    );
    const accepted = await inPty(
      repo,
      ["approve", blocked, "--contract", "--reason", REASON, "--onto", "main"],
      [{ keys: [blocked, ENTER], plain: true, prompt: TASK_PROMPT }],
    );

    expect(accepted.exitCode).toBe(0);
    expect(accepted.transcript).toContain(`Accept the changed contract of "${blocked}": ${REASON}`);
    expect(accepted.transcript).toContain("and move its base to the merge base of HEAD and main");
    expect(accepted.transcript).toContain(`Accepted the changed contract of "${blocked}"`);
  });

  test("forgets the trust record only when the person types revoke", async () => {
    await trustedCommands();
    const before = state(null);

    const kept = await inPty(
      repo,
      ["approve", "--config", "--revoke"],
      [{ keys: ["yes", ENTER], plain: true, prompt: REVOKE_PROMPT }],
    );
    expect(kept.exitCode).toBe(1);
    expect(kept.transcript).toContain(`Forget the trust record of ${repo.root}.`);
    expect(kept.transcript).toContain("so the trust record was kept");
    expect(state(null)).toEqual(before);

    const revoked = await inPty(
      repo,
      ["approve", "--config", "--revoke"],
      [{ keys: ["revoke", ENTER], plain: true, prompt: REVOKE_PROMPT }],
    );
    expect(revoked.exitCode).toBe(0);
    expect(revoked.transcript).toContain(`Revoked the trust record of ${repo.root}`);
    expect(listed(join(repo.parent, "home", ".ari", "trust"))).toEqual([]);
  });
});

describe("the summary and the confirmation", () => {
  test("a stage approval with --json keeps the prompt on stderr and only the document on stdout", async () => {
    const id = await designStage();

    const result = await ari(repo, ["approve", id, "--json"], { stdin: `${id}\n` });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(`Approve stage design of "${id}" as Ari Tester.\n${TASK_PROMPT}`);
    expect(JSON.parse(result.stdout)).toMatchObject({ by: "Ari Tester", id, stage: "design" });
  });

  test("an answer shows the question with hidden characters escaped and the answer", async () => {
    const id = await blockedTask(HIDDEN_QUESTION);

    const result = await ari(repo, ["approve", id, "--answer", "Red\u001b[2J", "--json"], { stdin: `${id}\n` });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(
      `Answer the question of "${id}": ${ESCAPED_QUESTION}\nwith: Red\\u001b[2J\n${TASK_PROMPT}`,
    );
    expect(JSON.parse(result.stdout)).toMatchObject({ id, status: "active" });
  });

  test("an accepted contract shows the reason and the base move", async () => {
    const id = await changedContract();

    const result = await ari(repo, ["approve", id, "--contract", "--reason", REASON, "--onto", "main", "--json"], {
      stdin: `${id}\n`,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(
      `Accept the changed contract of "${id}": ${REASON}\nand move its base to the merge base of HEAD and main\n${TASK_PROMPT}`,
    );
    expect(JSON.parse(result.stdout)).toMatchObject({ id, reason: REASON, status: "active" });
  });

  test("a revoke names the root and keeps the document on stdout", async () => {
    await trustedCommands();

    const result = await ari(repo, ["approve", "--config", "--revoke", "--json"], { stdin: "revoke\n" });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe(`Forget the trust record of ${repo.root}.\n${REVOKE_PROMPT}`);
    expect(JSON.parse(result.stdout)).toEqual({ action: "revoked", environment: true, root: repo.root });
  });

  test.each([
    ["another id", (_id: string) => "other\n", (id: string) => `The typed text is not "${id}"`],
    ["the id with a trailing space", (id: string) => `${id} \n`, (id: string) => `The typed text is not "${id}"`],
    ["an empty line", (_id: string) => "\n", (id: string) => `The typed text is not "${id}"`],
    ["the end of input", (_id: string) => "", (id: string) => `The input ended before "${id}" was typed`],
  ])("fails with ApproveNotConfirmed for %s", async (_name, typed, reason) => {
    const id = await designStage();
    const before = state(id);

    const result = await ari(repo, ["approve", id, "--json"], { stdin: typed(id) });

    expect(result.exitCode).toBe(1);
    expect(failure(result)).toEqual({
      _tag: "ApproveNotConfirmed",
      causes: [],
      exitCode: 1,
      hint: `Run the command again and type ${id} exactly`,
      message: `${reason(id)}, so nothing was recorded`,
    });
    expect(state(id)).toEqual(before);
  });

  test("a revoke that is not confirmed keeps the trust record", async () => {
    await trustedCommands();
    const before = state(null);

    const result = await ari(repo, ["approve", "--config", "--revoke", "--json"], { stdin: "Revoke\n" });

    expect(failure(result)).toMatchObject({
      _tag: "ApproveNotConfirmed",
      message: 'The typed text is not "revoke", so the trust record was kept',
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
    expect(`${approval.stderr}${answer.stderr}`).not.toContain("to confirm");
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
    expect(waiting.shown).toBe(`Approve stage implement of "${id}" as Ari Tester.\n${TASK_PROMPT}`);

    await expectOk(repo, ["done"]);
    expect(taskRecord(id).stage).toBe(2);
    const result = await waiting.type(`${id}\n`);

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
    const result = await waiting.type(`${id}\n`);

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
    const result = await waiting.type(`${id}\n`);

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
    expect(result.stderr).toBe(`Approve stage design of "${id}" as Ari Tester.\n${TASK_PROMPT}`);
    expect(taskRecord(id).approvals).toEqual([expect.objectContaining({ by: "Ari Tester", stage: "design" })]);
  });
});

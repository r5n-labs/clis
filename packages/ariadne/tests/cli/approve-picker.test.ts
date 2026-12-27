import { describe, expect, test } from "bun:test";
import {
  edit,
  FIRST_ANSWER,
  proposalFiles,
  propose,
  proposedAnswers,
  recordIn,
  reported,
  SECOND_ANSWER,
  twoBlockedTasks,
  UNTRUSTED,
  untrustedCommands,
  waitingStage,
  widenScope,
} from "../helpers/approve-batch";
import { ACCEPT, blockedTask, REASON, taskRecord } from "../helpers/approve-tasks";
import { ari, testPresence } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { DOWN, ENTER, ESCAPE, inPty } from "../helpers/pty";
import { CANCEL, inTerminalSteps, prompts, type Step } from "../helpers/terminal";

const PICK = "Which decisions do you want to record?";
const SPACE = " ";
const ALL = "a";
const YES = "y";
const TOUCH_ID = testPresence("accept");
const REPORT = ["approve"];
const NEEDS_ANSWER = "needs a typed answer; ";
const NEEDS_REASON = "needs a typed reason; ";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function pick(answer: Step["answer"]): Step {
  return { answer, kind: "multiselect", message: PICK };
}

function typed(message: string, answer: string): Step {
  return { answer, kind: "text", message };
}

describe("the picker of the bare form, with scripted prompts", () => {
  test("offers every open item with nothing preselected, and records only the picked one", async () => {
    const { first, second, side } = await proposedAnswers(repo);

    const session = await inTerminalSteps(repo, REPORT, [pick(["1"])], { env: TOUCH_ID });

    expect(session.exitCode, session.stderr).toBe(0);
    const [prompt] = prompts(session, PICK);
    expect(prompt?.initial).toBeNull();
    expect(prompt?.options).toEqual([
      expect.objectContaining({ disabled: false, label: `Answer ${first}` }),
      expect.objectContaining({ disabled: false, label: `Answer ${second}` }),
    ]);
    expect(prompt?.options[0]?.hint).toStartWith(`question: Which format?; answer: ${FIRST_ANSWER}`);
    expect(recordIn(repo.root, first).status).toBe("blocked");
    expect(recordIn(side, second).status).toBe("active");
    expect(session.stderr).toContain("Confirm with Touch ID.");
  });

  test("lists what can be recorded as it is before what needs a typed text, each in the order of the inbox", async () => {
    const { first, second } = await twoBlockedTasks(repo);
    widenScope(repo, first);
    await propose(repo, second, "--answer", SECOND_ANSWER);
    untrustedCommands(repo);

    const session = await inTerminalSteps(repo, REPORT, [pick(CANCEL)], { env: UNTRUSTED });

    const options = prompts(session, PICK)[0]?.options ?? [];
    expect(options.map(({ label, value }) => [value, label])).toEqual([
      ["0", `Trust the commands of ${repo.root}`],
      ["3", `Answer ${second}`],
      ["1", `Accept the changed contract of ${first}`],
      ["2", `Answer ${first}`],
    ]);
    expect(options.slice(0, 2).filter(({ hint }) => hint?.includes("needs a typed"))).toEqual([]);
    expect(options[2]?.hint).toStartWith(`${NEEDS_REASON}contract `);
    expect(options[3]?.hint).toBe(`${NEEDS_ANSWER}question: Which format?`);
  });

  test("asks for the texts that nobody proposed, and shows them as the person's own", async () => {
    const { first, second, side } = await twoBlockedTasks(repo);
    const steps = [
      pick(["0", "1"]),
      typed(`Your answer to ${first}\nquestion: Which format?`, ` ${FIRST_ANSWER} `),
      typed(`Your answer to ${second}\nquestion: Which markup?`, SECOND_ANSWER),
    ];

    const session = await inTerminalSteps(repo, REPORT, steps, { env: TOUCH_ID });

    expect(session.exitCode, session.stderr).toBe(0);
    expect(session.stderr).toContain(`  Answer    ${FIRST_ANSWER}\n`);
    expect(session.stderr).toContain("Confirm these 2 decisions with Touch ID.");
    expect(session.stderr).not.toContain("Written by");
    expect(recordIn(repo.root, first)).toMatchObject({ question: null, status: "active" });
    expect(JSON.stringify(recordIn(side, second).history)).toContain(SECOND_ANSWER);
  });

  test("asks for the reason of a changed contract and keeps the stage beside it", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    const reason = new RegExp(
      `^Why do you accept the changed contract of ${id}\\?\ncontract [0-9a-f]{12} -> [0-9a-f]{12}$`,
    );
    const seen = await inTerminalSteps(repo, REPORT, [pick(CANCEL)]);
    const hint = prompts(seen, PICK)[0]?.options.find(({ value }) => value === "0")?.hint ?? "";
    const contract = hint.replace(NEEDS_REASON, "");

    const session = await inTerminalSteps(
      repo,
      REPORT,
      [pick(["0", "1"]), typed(`Why do you accept the changed contract of ${id}?\n${contract}`, REASON)],
      { env: TOUCH_ID },
    );

    expect(session.exitCode, session.stderr).toBe(0);
    expect(prompts(session).at(-1)?.message).toMatch(reason);
    expect(taskRecord(repo, id).approvals).toHaveLength(1);
    expect(JSON.stringify(taskRecord(repo, id).history)).toContain(REASON);
  });

  test("refuses a picked stage without its contract before it asks for anything", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    const before = taskRecord(repo, id);

    const session = await inTerminalSteps(repo, REPORT, [pick(["1"])], { env: TOUCH_ID });

    expect(session.exitCode).toBe(1);
    expect(JSON.stringify(session.events)).toContain("only together with that contract");
    expect(taskRecord(repo, id)).toEqual(before);
  });

  test("skips the picker with one open item and prints what cannot be decided with its reason", async () => {
    const { first, second, side } = await proposedAnswers(repo);
    edit(`${proposalFiles(repo)}/${first}.answer.json`, '"historyLength": ', '"historyLength": 9');

    const session = await inTerminalSteps(repo, REPORT, [], { env: TOUCH_ID });

    expect(session.exitCode, session.stderr).toBe(0);
    expect(prompts(session)).toEqual([]);
    expect(session.stderr).toStartWith("1 cannot be decided as it is:\n");
    expect(session.stderr).toContain("refused: the proposal is stale");
    expect(recordIn(repo.root, first).status).toBe("blocked");
    expect(recordIn(side, second).status).toBe("active");
  });

  test("lists a stage whose changed contract cannot be accepted, with the reason, and asks nothing", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    await propose(repo, id, "--contract", "--reason", REASON);
    edit(`${proposalFiles(repo)}/${id}.contract.json`, '"historyLength": ', '"historyLength": 9');
    const before = taskRecord(repo, id);

    const session = await inTerminalSteps(repo, REPORT, [], { env: TOUCH_ID });

    expect(session.exitCode, session.stderr).toBe(0);
    expect(prompts(session)).toEqual([]);
    expect(session.stdout).toContain("2 cannot be decided as they are");
    expect(session.stdout).toContain("refused: its changed contract has to be accepted first");
    expect(taskRecord(repo, id)).toEqual(before);
  });

  test.each([
    ["the picker", (): Step[] => [pick(CANCEL)]],
    [
      "a text",
      (): Step[] => [pick(["0"]), typed("Your answer to add-the-first-part\nquestion: Which format?", CANCEL)],
    ],
  ])("records nothing when %s is cancelled", async (_name, steps) => {
    const { first, second, side } = await twoBlockedTasks(repo);

    const session = await inTerminalSteps(repo, REPORT, steps(), { env: TOUCH_ID });

    expect(session).toMatchObject({ exitCode: 0, stdout: "" });
    expect(session.stderr).not.toContain("Touch ID");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });

  test("offers the configured commands, which are shown before they are trusted", async () => {
    const id = await blockedTask(repo);
    await propose(repo, id, "--answer", FIRST_ANSWER);
    untrustedCommands(repo);

    const session = await inTerminalSteps(repo, REPORT, [pick(["0"])], { env: { ...TOUCH_ID, ...UNTRUSTED } });

    expect(session.exitCode, session.stderr).toBe(0);
    expect(prompts(session, PICK)[0]?.options[0]?.label).toBe(`Trust the commands of ${repo.root}`);
    expect(session.stderr).toContain("agents.builder.command: true {prompt}");
    expect(taskRecord(repo, id).status).toBe("blocked");
  });

  test("a terminal with --json gets the list and no prompt", async () => {
    await proposedAnswers(repo);

    const session = await inTerminalSteps(repo, ["approve", "--json"], []);

    expect(prompts(session)).toEqual([]);
    expect(JSON.parse(session.stdout)).toMatchObject({ command: expect.stringContaining(ACCEPT[1]) });
    expect(() => reported(session)).toThrow();
  });
});

describe("the picker of the bare form, in a pseudo-terminal", () => {
  test("space toggles one item, Enter goes on and y records it", async () => {
    const { first, second, side } = await proposedAnswers(repo);

    const run = await inPty(repo, REPORT, [
      { keys: [DOWN, SPACE, ENTER], prompt: PICK },
      { keys: [YES], shown: "Record this answer? [y/N] " },
    ]);

    expect(run).toMatchObject({ exitCode: 0, modeKept: true });
    expect(recordIn(repo.root, first).status).toBe("blocked");
    expect(recordIn(side, second).status).toBe("active");
  });

  test("a picks all, and one key confirms every decision", async () => {
    const { first, second, side } = await proposedAnswers(repo);

    const run = await inPty(repo, REPORT, [
      { keys: [ALL, ENTER], prompt: PICK },
      { keys: [YES], shown: "Record these 2 decisions? [y/N] " },
    ]);

    expect(run).toMatchObject({ exitCode: 0, modeKept: true });
    expect(run.transcript).toContain("1 of 2: Answer a blocked task");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["active", "active"]);
  });

  test("an empty text is refused where it is typed, and a typed one is recorded", async () => {
    const id = await blockedTask(repo);

    const run = await inPty(repo, REPORT, [
      { keys: [ENTER], prompt: `Your answer to ${id}` },
      { keys: [...FIRST_ANSWER, ENTER], shown: "Type a text" },
      { keys: [YES], shown: "Record this answer? [y/N] " },
    ]);

    expect(run.exitCode).toBe(0);
    expect(JSON.stringify(taskRecord(repo, id).history)).toContain(FIRST_ANSWER);
  });

  test.each([
    ["Enter with nothing picked, then Esc", [ENTER, ESCAPE]],
    ["Ctrl-C", ["\u0003"]],
  ])("%s records nothing", async (_name, keys) => {
    const { first, second, side } = await proposedAnswers(repo);

    const run = await inPty(repo, REPORT, [{ keys, prompt: PICK }]);

    expect(run).toMatchObject({ exitCode: 0, modeKept: true });
    expect(run.transcript).not.toContain("[y/N]");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });

  test("any key but y at the question records nothing", async () => {
    const { first, second, side } = await proposedAnswers(repo);

    const run = await inPty(repo, REPORT, [
      { keys: [ALL, ENTER], prompt: PICK },
      { keys: [ENTER], shown: "[y/N] " },
    ]);

    expect(run).toMatchObject({ exitCode: 0, modeKept: true });
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
    expect((await ari(repo, ["approve", "--json"])).stdout).toContain(first);
  });
});

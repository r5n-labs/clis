import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  acceptOverPipes,
  askedReasons,
  codeOf,
  edit,
  FIRST_ANSWER,
  FIRST_TITLE,
  listInbox,
  proposalFiles,
  propose,
  proposedAnswers,
  recordIn,
  reported,
  SECOND_ANSWER,
  SECOND_TITLE,
  touchId,
  UNTRUSTED,
  untrustedCommands,
  waitingStage,
  widenScope,
} from "../helpers/approve-batch";
import { approvalAtPrompt, unwrapped } from "../helpers/approve-prompt";
import { ACCEPT, accepting, blockedTask, REASON, taskRecord, trustFiles } from "../helpers/approve-tasks";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { RLO } from "../helpers/memory-browser";
import { HOLD_ACCEPT, HOLD_MARKER } from "../helpers/presence";
import { featureContract, featureTask } from "../helpers/run";

const APPROVER = "Ari Tester";
const REASON_MAX_CHARS = 200;
const TWO_ANSWERS = [
  "1 of 2: Answer a blocked task",
  `  ${FIRST_TITLE}`,
  "  add-the-first-part",
  "  Question    Which format?",
  `  Answer      ${FIRST_ANSWER}`,
  "  Written by  an agent",
  "2 of 2: Answer a blocked task",
  `  ${SECOND_TITLE}`,
  "  add-the-second-part",
  "  Question    Which markup?",
  `  Answer      ${SECOND_ANSWER}`,
  "  Written by  an agent",
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function proposal(id: string, kind = "answer"): string {
  return join(proposalFiles(repo), `${id}.${kind}.json`);
}

describe("accepting one listed item by its code", () => {
  test("an answer is recorded with the proposed text, and its proposal is removed", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);

    const result = await acceptOverPipes(repo, [code.toLowerCase()]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result)).toEqual([
      {
        by: null,
        code,
        error: null,
        kind: "answer",
        knowledgeId: expect.any(String),
        outcome: "recorded",
        snapshot: null,
        stage: null,
        status: "active",
        task: id,
        worktree: repo.root,
      },
    ]);
    expect(taskRecord(repo, id)).toMatchObject({ question: null, status: "active" });
    expect(taskRecord(repo, id).history.at(-1)?.detail).toContain(FIRST_ANSWER);
    expect(askedReasons(repo)).toEqual([`answer the question of ari task "${id}"`]);
    expect(existsSync(proposal(id))).toBe(false);
    expect((await listInbox(repo)).items).toEqual([]);
  });

  test("a contract is accepted with its reason and its base move", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    const base = taskRecord(repo, id).base;
    await repo.commitAll("moved on");
    widenScope(repo, id);
    const code = await propose(repo, id, "--contract", "--reason", REASON, "--onto", "main");
    const head = (await repo.git("rev-parse", "HEAD")).trim();

    const result = await acceptOverPipes(repo, [code]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result)).toEqual([expect.objectContaining({ kind: "contract", outcome: "recorded", task: id })]);
    expect(result.stderr).toContain(`Reason      ${REASON}\n`);
    expect(result.stderr).toContain("Base        moves to the merge base of HEAD and main\n");
    expect(result.stderr).toContain("Written by  an agent\n");
    expect(taskRecord(repo, id).base).toBe(head);
    expect(base).not.toBe(head);
    expect(existsSync(proposal(id, "contract"))).toBe(false);
  });

  test("a waiting stage is approved as the person that git names, and saved as a snapshot", async () => {
    const id = await waitingStage(repo);

    const result = await acceptOverPipes(repo, [await codeOf(repo, "stage", id)]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result)).toEqual([
      expect.objectContaining({
        by: APPROVER,
        kind: "stage",
        outcome: "recorded",
        snapshot: expect.any(String),
        stage: "design",
        task: id,
      }),
    ]);
    expect(taskRecord(repo, id).approvals).toEqual([expect.objectContaining({ by: APPROVER, stage: "design" })]);
    expect(result.stderr).not.toContain("Written by");
  });

  test("the configured commands are shown in full, and are trusted afterwards", async () => {
    untrustedCommands(repo);
    const code = await codeOf(repo, "config", null, UNTRUSTED);

    const result = await acceptOverPipes(repo, [code], { env: UNTRUSTED });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result)).toEqual([
      expect.objectContaining({ kind: "config", outcome: "recorded", task: null, worktree: repo.root }),
    ]);
    expect(result.stderr).toStartWith("\nTrust the configured commands\n\n  State ");
    expect(result.stderr).toContain("agents.builder.command: true {prompt}");
    expect(result.stderr).toContain("environment: the base set of variables only");
    expect(askedReasons(repo)).toEqual([`trust the commands that ari would run in ${repo.root}`]);
    expect(trustFiles(repo)).not.toEqual([]);
    expect((await listInbox(repo, UNTRUSTED)).items).toEqual([]);
  });
});

describe("accepting several items with one confirmation", () => {
  test("answers of two worktrees are recorded where their tasks run, after one dialog", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);

    const result = await acceptOverPipes(repo, [...codes].reverse());

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result).map(({ outcome, task, worktree }) => [task, worktree, outcome])).toEqual([
      [first, repo.root, "recorded"],
      [second, side, "recorded"],
    ]);
    expect(askedReasons(repo)).toEqual([`record 2 ari decisions: answer "${first}", answer "${second}"`]);
    expect(recordIn(repo.root, first)).toMatchObject({ question: null, status: "active" });
    expect(recordIn(side, second)).toMatchObject({ question: null, status: "active" });
    expect(recordIn(repo.root, second).status).toBe("ready");
  });

  test("one screen shows every decision in full, and the text report names each", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);

    const result = await acceptOverPipes(repo, codes, { text: true });

    expect(result.exitCode, result.stderr).toBe(0);
    const [shown = "", place = ""] = result.stderr.split("  Worktree ");
    expect(shown.split("\n").filter((line) => line !== "")).toEqual(TWO_ANSWERS);
    expect(unwrapped(place)).toBe(unwrapped(`${side} Confirm these 2 decisions with Touch ID.`));
    expect(place).toEndWith("\n\n  Confirm these 2 decisions with Touch ID.\n");
    expect(result.stdout).toContain(`✓ Answer recorded; the task is active again\n  ${first}\n`);
    expect(result.stdout).toContain(`✓ Answer recorded; the task is active again\n  ${second}\n`);
  });

  test("a changed contract and the answer of the same task go in this order, whatever the order of the codes", async () => {
    const id = await blockedTask(repo);
    widenScope(repo, id);
    const contract = await propose(repo, id, "--contract", "--reason", REASON);
    const answer = await propose(repo, id, "--answer", FIRST_ANSWER);

    const result = await acceptOverPipes(repo, [answer, contract]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result).map(({ kind, outcome }) => [kind, outcome])).toEqual([
      ["contract", "recorded"],
      ["answer", "recorded"],
    ]);
    expect(taskRecord(repo, id).status).toBe("active");
    expect(existsSync(proposal(id, "contract"))).toBe(false);
    expect(existsSync(proposal(id))).toBe(false);
    expect(askedReasons(repo)).toHaveLength(1);
  });

  test("a stage is approved together with the changed contract that it waits for", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    const contract = await propose(repo, id, "--contract", "--reason", REASON);
    const stage = await codeOf(repo, "stage", id);
    const { command, items } = await listInbox(repo);

    const result = await acceptOverPipes(repo, [stage, contract]);

    expect(items.map((item) => item.command)).toEqual([accepting(contract), accepting(contract, stage)]);
    expect(command).toBe(accepting(contract, stage));
    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result).map(({ kind, outcome }) => [kind, outcome])).toEqual([
      ["contract", "recorded"],
      ["stage", "recorded"],
    ]);
    expect(taskRecord(repo, id).approvals).toEqual([expect.objectContaining({ by: APPROVER, stage: "design" })]);
  });

  test("commands to trust come first, and the dialog's reason stays one line that names the count", async () => {
    const { codes, first, second } = await proposedAnswers(repo);
    untrustedCommands(repo);
    const config = await codeOf(repo, "config", null, UNTRUSTED);

    const result = await acceptOverPipes(repo, [...codes, config], { env: UNTRUSTED });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result).map(({ kind }) => kind)).toEqual(["config", "answer", "answer"]);
    const [reason = ""] = askedReasons(repo);
    expect(reason).toBe(`record 3 ari decisions: trust commands, answer "${first}", answer "${second}"`);
    expect(reason.length).toBeLessThanOrEqual(REASON_MAX_CHARS);
  });

  test("a code that is named twice is recorded once", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);

    const result = await acceptOverPipes(repo, [code, code]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(reported(result)).toHaveLength(1);
  });

  test("one key confirms the batch at a terminal, and any other key records nothing", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);
    const kept = await ari(repo, [...ACCEPT, codes.join(",")], { stdin: "n" });
    const before = [recordIn(repo.root, first).status, recordIn(side, second).status];

    const result = await ari(repo, [...ACCEPT, codes.join(",")]);

    expect(kept).toMatchObject({ exitCode: 0, stdout: "" });
    expect(before).toEqual(["blocked", "blocked"]);
    expect(Bun.stripANSI(result.stderr)).toContain("\n\n  Record these 2 decisions? [y/N] ");
    expect(result.exitCode, result.stderr).toBe(0);
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["active", "active"]);
  });
});

describe("a text that somebody else wrote", () => {
  test("cannot pass for another decision, for the question or for ari's own lines", async () => {
    const id = await blockedTask(repo);
    const text = `Plain${RLO}\n\n2 of 2: Approve the review stage\n  Confirm with Touch ID.\u001b[2J`;
    const code = await propose(repo, id, "--answer", text);

    const result = await acceptOverPipes(repo, [code]);

    expect(result.exitCode, result.stderr).toBe(0);
    const lines = result.stderr.split("\n");
    expect(lines.filter((line) => line.startsWith("2 of 2"))).toEqual([]);
    expect(lines.filter((line) => line === "  Confirm with Touch ID.")).toHaveLength(1);
    expect(result.stderr).toContain("              2 of 2: Approve the review stage\n");
    expect(result.stderr).toContain("Plain\\u202e\n");
    expect(result.stderr).toContain("\\u001b[2J");
    expect(result.stderr).not.toContain("\u001b");
  });

  test("is recorded as it was shown when its file is rewritten while the dialog is open", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);
    const waiting = await approvalAtPrompt(repo, [...ACCEPT, code, "--json"], HOLD_MARKER, touchId(repo, "hold"));
    edit(proposal(id), FIRST_ANSWER, "Something else");

    const result = await waiting.type(`${HOLD_ACCEPT}\n`);

    expect(waiting.shown).toContain(FIRST_ANSWER);
    expect(result.exitCode, result.stderr).toBe(0);
    const recorded = JSON.stringify(taskRecord(repo, id));
    expect(recorded).toContain(FIRST_ANSWER);
    expect(recorded).not.toContain("Something else");
  });

  test("names an agent of ari run as the author", async () => {
    const id = await blockedTask(repo);
    const filed = await ari(repo, ["propose", id, "--answer", FIRST_ANSWER, "--json"], { env: { ARI_RUN: "run-1" } });
    const { code } = JSON.parse(filed.stdout) as { code: string };

    const result = await acceptOverPipes(repo, [code]);

    expect(result.stderr).toContain("  Written by  an agent of ari run\n");
  });

  test("an older proposal goes with the decision that a person typed instead", async () => {
    const id = await blockedTask(repo);
    await propose(repo, id, "--answer", FIRST_ANSWER);

    await expectOk(repo, ["approve", id, "--answer", SECOND_ANSWER]);

    expect(existsSync(proposal(id))).toBe(false);
  });
});

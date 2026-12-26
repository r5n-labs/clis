import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { candidatesWith } from "../../src/services/approvals/choices";
import type { Candidate } from "../../src/services/approvals/items";
import {
  acceptOverPipes,
  askedReasons,
  codeOf,
  edit,
  FIRST_ANSWER,
  listInbox,
  proposalFiles,
  propose,
  proposedAnswers,
  recordIn,
  touchId,
  UNTRUSTED,
  untrustedCommands,
  waitingStage,
  widenScope,
} from "../helpers/approve-batch";
import { approvalAtPrompt } from "../helpers/approve-prompt";
import { ACCEPT, blockedTask, failure, REASON, stateOf, taskRecord, trustFiles } from "../helpers/approve-tasks";
import { type AriResult, ariWithoutTerminal } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { HOLD_ACCEPT, HOLD_MARKER, rejectedWith } from "../helpers/presence";

type Prepared = { codes: string[]; env?: Record<string, string>; tasks: string[] };

const CONFIG = join(".ari", "config.json");
const UNKNOWN = "00000000";
const USAGE_EXIT = 2;
const FAILURE_EXIT = 1;
const GITHUB_TOKEN = ["gh", "p_", "A".repeat(36)].join("");
const OTHER_COMMANDS = JSON.stringify({ agents: { builder: { command: ["false", "{prompt}"] } } });

const USAGE: [string, string[]][] = [
  ["an empty list", [""]],
  ["only separators", [", ,"]],
  ["an empty code at the end", ["7K2M9QXA,"]],
  ["an empty code between two", ["7K2M9QXA,,3FW8R1TB"]],
  ["a word that is too short", ["7K2M9QX"]],
  ["a character outside the alphabet", ["7K2M9QXU"]],
  ["one malformed code among good ones", ["7K2M9QXA,nonsense"]],
  ["an answer", ["7K2M9QXA", "--answer", "Plain"]],
  ["a contract", ["7K2M9QXA", "--contract", "--reason", REASON]],
  ["a reason", ["7K2M9QXA", "--reason", REASON]],
  ["a base", ["7K2M9QXA", "--onto", "main"]],
  ["the commands", ["7K2M9QXA", "--config"]],
  ["--yes", ["7K2M9QXA", "--yes"]],
  ["--revoke", ["7K2M9QXA", "--revoke"]],
  ["a task id", ["7K2M9QXA", "add-the-feature"]],
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function rewrite(id: string, kind: string, from: string, to: string): void {
  edit(join(proposalFiles(repo), `${id}.${kind}.json`), from, to);
}

async function refusedUnasked({ codes, env, tasks }: Prepared): Promise<AriResult> {
  const before = tasks.map((id) => stateOf(repo, id));

  const result = await acceptOverPipes(repo, codes, { env });

  expect(result.exitCode, result.stdout).toBe(FAILURE_EXIT);
  expect(askedReasons(repo)).toEqual([]);
  expect(tasks.map((id) => stateOf(repo, id))).toEqual(before);
  return result;
}

async function changedWhileOpen(
  codes: readonly string[],
  change: () => void,
  env: Record<string, string> = {},
): Promise<AriResult> {
  const waiting = await approvalAtPrompt(repo, [...ACCEPT, codes.join(","), "--json"], HOLD_MARKER, {
    ...touchId(repo, "hold"),
    ...env,
  });
  change();
  return waiting.type(`${HOLD_ACCEPT}\n`);
}

describe("--accept before anybody is asked", () => {
  test.each(USAGE)("treats %s as a usage error", async (_name, args) => {
    const result = await ariWithoutTerminal(repo, [...ACCEPT, ...args, "--json"], { env: touchId(repo, "accept") });

    expect(result.exitCode).toBe(USAGE_EXIT);
    expect(failure(result)._tag).toBe("UsageError");
    expect(askedReasons(repo)).toEqual([]);
  });

  test("refuses every code when one of them is unknown", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);

    const result = await refusedUnasked({ codes: [code, UNKNOWN], tasks: [id] });

    expect(failure(result)._tag).toBe("ApproveCodeUnknown");
    expect(failure(result).message).toContain(UNKNOWN);
    expect(failure(result).message).not.toContain(code);
    expect(failure(result).message).toContain("nothing was recorded");
  });

  test("refuses the code of a proposal that was rewritten after the list", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);
    rewrite(id, "answer", FIRST_ANSWER, "Something else");

    const result = await refusedUnasked({ codes: [code], tasks: [id] });

    expect(failure(result)._tag).toBe("ApproveCodeUnknown");
  });

  test("refuses the code of a stage whose working tree changed after the list", async () => {
    const id = await waitingStage(repo);
    const code = await codeOf(repo, "stage", id);
    repo.write("src/later.txt", "changed\n");

    const result = await refusedUnasked({ codes: [code], tasks: [id] });

    expect(failure(result)._tag).toBe("ApproveCodeUnknown");
  });

  test("refuses a code that was already recorded", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);
    await acceptOverPipes(repo, [code]);
    const recorded = stateOf(repo, id);

    const result = await acceptOverPipes(repo, [code]);

    expect(failure(result)._tag).toBe("ApproveCodeUnknown");
    expect(askedReasons(repo)).toHaveLength(1);
    expect(stateOf(repo, id)).toEqual(recorded);
  });

  test("refuses a code that two items share", async () => {
    const twin = (task: string): Candidate => ({ item: { code: UNKNOWN, task } }) as unknown as Candidate;

    const error = await rejectedWith(
      Promise.try(() => candidatesWith([twin("a"), twin("b")], [UNKNOWN])),
      "ApproveCodeAmbiguous",
    );

    expect(error.message).toBe(`2 decisions have the code ${UNKNOWN}, so nothing was recorded`);
  });

  test("refuses an item without its text and says how it gets one", async () => {
    const id = await blockedTask(repo);
    const code = await codeOf(repo, "answer", id);

    const result = await refusedUnasked({ codes: [code], tasks: [id] });

    expect(failure(result)._tag).toBe("ApproveItemIncomplete");
    expect(failure(result).message).toContain("still needs an answer");
    expect(failure(result).hint).toContain("ari propose");
  });

  test("refuses a stage without the changed contract that it waits for", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    const code = await codeOf(repo, "stage", id);

    const result = await refusedUnasked({ codes: [code], tasks: [id] });

    expect(failure(result)._tag).toBe("ApproveContractFirst");
    expect(failure(result).message).toContain("nothing was recorded");
  });

  test("refuses inside an unattended run", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);

    const result = await refusedUnasked({ codes: [code], env: { ARI_RUN: "run-1" }, tasks: [id] });

    expect(failure(result)._tag).toBe("InsideRun");
  });

  test("finds a contract with problems, for every decision of the batch", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);
    edit(join(repo.root, ".ari", "tasks", `${first}.md`), '"checks":["feature"]', '"checks":["missing"]');
    const contract = await propose(repo, first, "--contract", "--reason", REASON);

    const result = await acceptOverPipes(repo, [codes[1], contract]);

    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(result.stdout).toContain("missing");
    expect(askedReasons(repo)).toEqual([]);
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });

  test("finds an answer with private data that was planted past the proposing command", async () => {
    const id = await blockedTask(repo);
    await propose(repo, id, "--answer", FIRST_ANSWER);
    rewrite(id, "answer", FIRST_ANSWER, `Use ${GITHUB_TOKEN}`);
    const code = (await listInbox(repo)).items[0]?.code ?? UNKNOWN;
    const before = stateOf(repo, id);

    const result = await acceptOverPipes(repo, [code]);

    expect(code).not.toBe(UNKNOWN);
    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(askedReasons(repo)).toEqual([]);
    expect(stateOf(repo, id)).toEqual(before);
  });
});

describe("a change while the dialog of a batch is open", () => {
  test("to one task's contract refuses both decisions", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);

    const result = await changedWhileOpen(codes, () => widenScope(repo, first));

    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(failure(result)._tag).toBe("ApproveTaskChanged");
    expect(failure(result).message).toContain("nothing was recorded");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });

  test("to the last task's question refuses both decisions", async () => {
    const { codes, first, second, side } = await proposedAnswers(repo);
    const path = join(side, ".ari", "tasks", `${second}.json`);

    const result = await changedWhileOpen(codes, () => edit(path, "Which markup?", "Which colour?"));

    expect(failure(result)._tag).toBe("ApproveTaskChanged");
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });

  test("to the working tree of a stage refuses it with the contract before it", async () => {
    const id = await waitingStage(repo);
    widenScope(repo, id);
    const contract = await propose(repo, id, "--contract", "--reason", REASON);
    const stage = await codeOf(repo, "stage", id);
    const before = taskRecord(repo, id);

    const result = await changedWhileOpen([contract, stage], () => repo.write("src/later.txt", "changed\n"));

    expect(failure(result)._tag).toBe("ApproveTaskChanged");
    expect(taskRecord(repo, id)).toEqual(before);
  });

  test("to the commands refuses them and the answer beside them", async () => {
    const id = await blockedTask(repo);
    const answer = await propose(repo, id, "--answer", FIRST_ANSWER);
    untrustedCommands(repo);
    const config = await codeOf(repo, "config", null, UNTRUSTED);

    const change = (): void => {
      repo.write(".ari/config.json", OTHER_COMMANDS);
    };
    const result = await changedWhileOpen([config, answer], change, UNTRUSTED);

    expect(failure(result)._tag).toBe("TrustedCommandsChanged");
    expect(trustFiles(repo)).toEqual([]);
    expect(taskRecord(repo, id).status).toBe("blocked");
  });

  test("to the commands of one worktree trusts those of the other one neither", async () => {
    await repo.commitAll("before the side worktree");
    const side = join(repo.parent, "side");
    await repo.git("worktree", "add", "--quiet", side, "-b", "side");
    const sideConfig = join(side, CONFIG);
    untrustedCommands(repo);
    writeFileSync(sideConfig, OTHER_COMMANDS);
    const { items } = await listInbox(repo, UNTRUSTED);
    const codes = items.map(({ code }) => code ?? UNKNOWN);

    const result = await changedWhileOpen(codes, () => edit(sideConfig, "false", "echo"), UNTRUSTED);

    expect(items.map(({ kind }) => kind)).toEqual(["config", "config"]);
    expect(failure(result)._tag).toBe("TrustedCommandsChanged");
    expect(trustFiles(repo)).toEqual([]);
  });

  test.each([
    ["a cancelled dialog", "cancel", "ApproveNotConfirmed"],
    ["no terminal, key or Touch ID", "unavailable", "ApproveNeedsTerminal"],
  ] as const)("with %s nothing is recorded for any decision", async (_name, presence, tag) => {
    const { codes, first, second, side } = await proposedAnswers(repo);

    const result = await acceptOverPipes(repo, codes, { presence });

    expect(result.exitCode).toBe(FAILURE_EXIT);
    expect(failure(result)._tag).toBe(tag);
    expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["blocked", "blocked"]);
  });
});

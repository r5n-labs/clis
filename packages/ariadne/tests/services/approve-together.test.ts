import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { confirmationReason } from "../../src/commands/approve-sections";
import type { TaskRecord } from "../../src/domain/types";
import { type Choice, choiceOf } from "../../src/services/approvals/choices";
import { displayedSigner, type PendingDecision } from "../../src/services/approvals/displayed";
import { recordDecision, rehearseDecision } from "../../src/services/approvals/record";
import { requireSameState } from "../../src/services/approvals/state";
import type { Decision, DecisionSigner } from "../../src/services/decisions/recording";
import { presenceReason, REASON_MAX_CHARS } from "../../src/services/presence/confirm";
import { edit, FIRST_ANSWER, waitingStage, widenScope } from "../helpers/approve-batch";
import { blockedTask, REASON } from "../helpers/approve-tasks";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { rejectedWith } from "../helpers/presence";

type Kind = PendingDecision["kind"];

const APPROVER = "Ari Tester";
const CHANGED = "ApproveTaskChanged";
const MANY_TASKS = 40;
const GIT_OWN = [join("repo", ".git", "index"), join("repo", ".git", "objects")];
const NOT_SIGNED = "the test signer stops here";
const PRIVATE_DATA = ["gh", "p_", "A".repeat(36)].join("");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

const PREPARED: Record<Kind, () => Promise<PendingDecision>> = {
  answer: async () => ({ answer: FIRST_ANSWER, id: await blockedTask(repo), kind: "answer" }),
  contract: async () => {
    const id = await blockedTask(repo);
    widenScope(repo, id);
    return { id, kind: "contract", onto: "main", reason: REASON };
  },
  stage: async () => ({ by: APPROVER, id: await waitingStage(repo), kind: "stage" }),
};
const KINDS: Kind[] = ["answer", "contract", "stage"];

function everyFile(): Map<string, string> {
  const names = readdirSync(repo.parent, { recursive: true })
    .map(String)
    .filter((name) => !GIT_OWN.some((own) => name.startsWith(own)) && statSync(join(repo.parent, name)).isFile());
  return new Map(names.map((name) => [name, readFileSync(join(repo.parent, name), "latin1")]));
}

function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((name) => before.get(name) !== after.get(name));
}

function capturing(signed: Decision[]): DecisionSigner {
  return {
    sign: async (decision) => {
      signed.push(decision);
      throw new Error(NOT_SIGNED);
    },
    summary: "",
  };
}

async function messageOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    if (error instanceof Error) return error instanceof Exit ? error._tag : error.message;
    throw error;
  }
  throw new Error("expected the recording to stop");
}

async function recordedContract(id: string): Promise<{ before: TaskRecord; left: TaskRecord }> {
  const before = (await choiceOf(repo.root, { answer: FIRST_ANSWER, id, kind: "answer" })).state.stored.task.record;
  widenScope(repo, id);
  const { record } = await recordDecision(repo.root, { id, kind: "contract", onto: undefined, reason: REASON }, null);
  return { before, left: record };
}

describe("the rehearsal of a decision", () => {
  test.each(KINDS)("of the kind %s leaves every file but git's index and objects as it was", async (kind) => {
    const decision = await PREPARED[kind]();
    const before = everyFile();

    await rehearseDecision(repo.root, decision);

    expect(changedFiles(before, everyFile())).toEqual([]);
    await recordDecision(repo.root, decision, null);
    expect(changedFiles(before, everyFile())).not.toEqual([]);
  });

  test("fails with the recording service's own error", async () => {
    const id = await blockedTask(repo);
    edit(join(repo.root, ".ari", "tasks", `${id}.md`), '"checks":["feature"]', '"checks":["missing"]');
    const before = everyFile();

    const contract = await messageOf(
      rehearseDecision(repo.root, { id, kind: "contract", onto: undefined, reason: REASON }),
    );
    const answer = await messageOf(rehearseDecision(repo.root, { answer: PRIVATE_DATA, id, kind: "answer" }));

    expect(contract).not.toContain("rehearsal");
    expect(answer).not.toContain("rehearsal");
    expect(changedFiles(before, everyFile())).toEqual([]);
  });
});

describe("a decision that follows another one of the same batch", () => {
  test("is compared with the record that the earlier one left, not with the one that was shown", async () => {
    const id = await blockedTask(repo);
    const { before, left } = await recordedContract(id);
    const { decision, frozen, stage } = await choiceOf(repo.root, { answer: FIRST_ANSWER, id, kind: "answer" });
    const signed: Decision[] = [];
    const answered = (record: TaskRecord): Promise<string> =>
      messageOf(
        recordDecision(repo.root, decision, displayedSigner(capturing(signed), { decision, frozen, record, stage })),
      );

    expect(await answered(before)).toBe(CHANGED);
    expect(signed).toEqual([]);
    expect(await answered(left)).toBe(NOT_SIGNED);
    expect(signed).toHaveLength(1);
  });

  test("is refused when anything but ari changed its task in between", async () => {
    const id = await blockedTask(repo);
    const { left } = await recordedContract(id);
    const { decision, frozen } = await choiceOf(repo.root, { answer: FIRST_ANSWER, id, kind: "answer" });
    const same = { decision, frozen, record: left };
    await requireSameState(repo.root, same);

    edit(join(repo.root, ".ari", "tasks", `${id}.md`), '"docs/**"', '"elsewhere/**"');
    const error = await rejectedWith(requireSameState(repo.root, same, "this decision was not recorded"), CHANGED);

    expect(error.message).toContain("its contract changed");
    expect(error.message).toContain("this decision was not recorded");
  });
});

describe("the reason in the dialog of a batch", () => {
  test("is one line within the limit that starts with the count, however many decisions there are", async () => {
    const id = await blockedTask(repo);
    const choice = await choiceOf(repo.root, { answer: FIRST_ANSWER, id, kind: "answer" });
    const choices: Choice[] = Array.from({ length: MANY_TASKS }, () => choice);

    const reason = presenceReason(confirmationReason(choices));

    expect(reason).toStartWith(`record ${MANY_TASKS} ari decisions: answer "${id}", answer "${id}"`);
    expect(reason).not.toContain("\n");
    expect(reason.length).toBeLessThanOrEqual(REASON_MAX_CHARS);
  });
});

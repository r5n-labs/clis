import { describe, expect, test } from "bun:test";
import type { TaskRecord } from "../../src/domain/types";
import { isStale, parseProposal } from "../../src/services/approvals/proposal-schema";

const AT = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-22T11:00:00.000Z";
const BASIS = { historyLength: 2, lastEventAt: AT };
const ANSWER = {
  answer: "Plain text",
  author: "agent",
  basis: BASIS,
  kind: "answer",
  proposedAt: LATER,
  task: "add-the-thing",
  v: 1,
  worktree: "/work/main",
};
const CONTRACT = {
  author: "run",
  basis: { historyLength: 0, lastEventAt: null },
  kind: "contract",
  onto: "main",
  proposedAt: LATER,
  reason: "The loader needs a second file",
  task: "add-the-thing",
  v: 1,
  worktree: "/work/side",
};

function recordWith(times: readonly string[]): TaskRecord {
  const history = times.map((at) => ({ at, by: null, detail: null, stage: null, type: "started" }));
  return { history } as unknown as TaskRecord;
}

describe("parseProposal", () => {
  test("accepts an answer and a contract proposal as they are", () => {
    expect(parseProposal(ANSWER)).toEqual(ANSWER as ReturnType<typeof parseProposal>);
    expect(parseProposal(CONTRACT)).toEqual(CONTRACT as ReturnType<typeof parseProposal>);
    const { onto: _onto, ...withoutOnto } = CONTRACT;
    expect(parseProposal(withoutOnto)).toEqual(withoutOnto as ReturnType<typeof parseProposal>);
  });

  test.each([
    ["an unknown key", { ...ANSWER, extra: 1 }],
    ["another version", { ...ANSWER, v: 2 }],
    ["an unknown kind", { ...ANSWER, kind: "stage" }],
    ["an unknown author", { ...ANSWER, author: "person" }],
    ["a task that is not a task id", { ...ANSWER, task: "Not_An_Id" }],
    ["an answer proposal without an answer", { ...ANSWER, answer: undefined }],
    ["an empty answer", { ...ANSWER, answer: "" }],
    ["an answer proposal with a reason", { ...ANSWER, reason: "Why" }],
    ["an answer proposal with --onto", { ...ANSWER, onto: "main" }],
    ["a contract proposal without a reason", { ...CONTRACT, reason: undefined }],
    ["a contract proposal with an answer", { ...CONTRACT, answer: "A" }],
    ["an empty onto", { ...CONTRACT, onto: "" }],
    ["a fractional history length", { ...ANSWER, basis: { ...BASIS, historyLength: 1.5 } }],
    ["a basis with an unknown key", { ...ANSWER, basis: { ...BASIS, extra: 1 } }],
    ["a missing worktree", { ...ANSWER, worktree: undefined }],
    ["an array", [ANSWER]],
  ])("rejects %s", (_name, value) => {
    expect(() => parseProposal(value)).toThrow();
  });
});

describe("isStale", () => {
  test("is false while the history length and the last event's time match", () => {
    expect(isStale(parseProposal(ANSWER), recordWith([AT, AT]))).toBe(false);
    expect(isStale(parseProposal(CONTRACT), recordWith([]))).toBe(false);
  });

  test("is true once an event was added or the last one differs", () => {
    expect(isStale(parseProposal(ANSWER), recordWith([AT, AT, LATER]))).toBe(true);
    expect(isStale(parseProposal(ANSWER), recordWith([AT, LATER]))).toBe(true);
  });
});

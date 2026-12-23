import { describe, expect, test } from "bun:test";
import { deepFreeze } from "../../src/domain/freeze";
import { sha256Hex } from "../../src/domain/hash";
import { stableStringify } from "../../src/domain/json";
import type { Amendment } from "../../src/domain/record";
import {
  addNote,
  amend,
  amendedText,
  amendedValues,
  approve,
  block,
  frozenDigest,
  markReady,
  newRecord,
  recordFailure,
  recordStageSuccess,
  recordWaiting,
  resolve,
  start,
  withSignature,
} from "../../src/domain/record";
import type {
  ApprovedStage,
  FailedAttempt,
  GateResult,
  HistoryEvent,
  SignatureEntry,
  StageEvidence,
  TaskRecord,
  TaskStatus,
} from "../../src/domain/types";
import { parseRecord } from "../../src/services/record-schema";
import { exitFrom } from "../helpers/errors";

const AT = "2026-11-29T10:00:00.000Z";
const LATER = "2026-11-29T11:00:00.000Z";
const BASE = "a".repeat(40);
const CONTRACT_HASH = "c".repeat(64);
const GATES_HASH = "7".repeat(64);
const LOCKS = { "src/locked.ts": "1".repeat(64) };
const TESTS = { "src/a.test.ts": "2".repeat(64) };
const FROZEN = { contractHash: CONTRACT_HASH, gatesHash: GATES_HASH, lockHashes: LOCKS, stageTestHashes: TESTS };

function approved(stage: string): ApprovedStage {
  return { artifactHashes: {}, by: "Ice", stage, treeHash: "4".repeat(40) };
}

function gate(kind: GateResult["gate"], ok: boolean): GateResult {
  return { checks: [], details: [], gate: kind, ok, summary: ok ? "passed" : "failed" };
}

function evidence(stage: string, at = LATER): StageEvidence {
  return { at, gates: [gate("checks", true)], stage, testHashes: TESTS, treeHash: "t".repeat(40) };
}

function failure(stage: string): FailedAttempt {
  return {
    at: LATER,
    gates: [gate("checks", false), gate("scope", false), gate("locked", true)],
    stage,
    treeHash: "f",
  };
}

function active(): TaskRecord {
  return deepFreeze(start(markReady(newRecord("task", AT), AT), BASE, FROZEN, AT));
}

function amendment(overrides: Partial<Amendment> = {}): Amendment {
  return {
    base: null,
    contractHash: CONTRACT_HASH,
    gatesHash: GATES_HASH,
    lockHashes: {},
    reason: "Why",
    stage: null,
    stageTestHashes: TESTS,
    ...overrides,
  };
}

function withStatus(status: TaskStatus): TaskRecord {
  return deepFreeze({ ...newRecord("task", AT), status });
}

describe("lifecycle", () => {
  test("moves a task from draft through every stage to done", () => {
    const draft = deepFreeze(newRecord("task", AT));
    const ready = deepFreeze(markReady(draft, AT));
    const started = deepFreeze(start(ready, BASE, FROZEN, AT));
    const advanced = deepFreeze(recordStageSuccess(started, evidence("red"), 2, { "src/a.test.ts": "3".repeat(64) }));
    const done = recordStageSuccess(advanced, evidence("green"), 2, {});

    expect(draft).toMatchObject({ attempts: 0, stage: 0, status: "draft" });
    expect(ready.status).toBe("ready");
    expect(started).toMatchObject({
      base: BASE,
      contractHash: CONTRACT_HASH,
      gatesHash: GATES_HASH,
      lockHashes: LOCKS,
      stage: 0,
      stageTestHashes: TESTS,
      status: "active",
    });
    expect(advanced).toMatchObject({
      stage: 1,
      stageTestHashes: { "src/a.test.ts": "3".repeat(64) },
      status: "active",
    });
    expect(done).toMatchObject({ stage: 1, status: "done" });
    expect(done.evidence.map((entry) => entry.stage)).toEqual(["red", "green"]);
    expect(done.history.map((event) => [event.type, event.stage])).toEqual([
      ["created", null],
      ["ready", null],
      ["started", null],
      ["advanced", "red"],
      ["done", "green"],
    ]);
  });

  test("leaves the input record untouched", () => {
    const record = active();
    const snapshot = structuredClone(record);

    recordFailure(record, failure("implement"), 3);
    amend(record, amendment({ contractHash: "d".repeat(64), reason: "Scope grew" }), LATER);
    addNote(approve(record, approved("implement"), LATER), "Remember the cache", LATER);

    expect(record).toEqual(snapshot);
  });

  test.each<[string, TaskStatus, (record: TaskRecord) => TaskRecord, string, string]>([
    ["mark ready", "ready", (record) => markReady(record, AT), "mark ready", "Run 'ari task task --start'"],
    [
      "start",
      "draft",
      (record) => start(record, BASE, FROZEN, AT),
      "start",
      "Complete the contract, then run 'ari task task --start'",
    ],
    [
      "start",
      "blocked",
      (record) => start(record, BASE, FROZEN, AT),
      "start",
      "A person answers it with 'ari approve task --answer <text>'",
    ],
    [
      "finish",
      "ready",
      (record) => recordStageSuccess(record, evidence("a"), 1, {}),
      "record a passed stage for",
      "Run 'ari task task --start'",
    ],
    [
      "fail",
      "blocked",
      (record) => recordFailure(record, failure("a"), 3),
      "record a failed attempt for",
      "A person answers it with 'ari approve task --answer <text>'",
    ],
    ["block", "ready", (record) => block(record, "Why?", AT), "block", "Run 'ari task task --start'"],
    [
      "resolve",
      "active",
      (record) => resolve(record, "Yes", AT),
      "resolve",
      "Run 'ari done' to finish the current stage",
    ],
    [
      "approve",
      "blocked",
      (record) => approve(record, approved("design"), AT),
      "approve",
      "A person answers it with 'ari approve task --answer <text>'",
    ],
  ])("refuses to %s a %s task", (_action, status, transition, verb, hint) => {
    const error = exitFrom(() => transition(withStatus(status)));

    expect(error.message).toStartWith(`Cannot ${verb} task "task": it is ${status}, not `);
    expect(error.hint).toBe(hint);
  });
});

describe("recordStageSuccess", () => {
  test("clears the last failure but keeps the attempt count", () => {
    const failed = recordFailure(active(), failure("implement"), 3);
    const passed = recordStageSuccess(failed, evidence("implement"), 2, {});

    expect(passed).toMatchObject({ attempts: 1, lastFailure: null, stage: 1 });
  });

  test("rejects a stage count that the record has already passed", () => {
    expect(() => recordStageSuccess(active(), evidence("implement"), 0, {})).toThrow(
      'Stage 0 of task "task" is outside a pack of 0 stages',
    );
  });
});

describe("recordFailure", () => {
  test("counts the attempt and keeps it as the last failure", () => {
    const attempt = failure("implement");
    const failed = recordFailure(active(), attempt, 3);

    expect(failed).toMatchObject({ attempts: 1, lastFailure: attempt, question: null, status: "active" });
    expect(failed.history.at(-1)).toEqual({
      at: LATER,
      by: null,
      detail: "attempt 1 of 3: checks, scope",
      stage: "implement",
      type: "failed",
    });
  });

  test("blocks the task when the attempt budget is exhausted", () => {
    const once = recordFailure(active(), failure("implement"), 2);
    const twice = recordFailure(once, failure("implement"), 2);

    expect(twice).toMatchObject({ attempts: 2, question: "attempt budget exhausted", status: "blocked" });
    expect(twice.history.slice(-2).map((event) => [event.type, event.detail])).toEqual([
      ["failed", "attempt 2 of 2: checks, scope"],
      ["blocked", "attempt budget exhausted"],
    ]);
  });
});

describe("local ids in a recorded attempt", () => {
  const LOCAL_ID = "local:0123456789ab";
  const attempt: FailedAttempt = {
    at: LATER,
    gates: [
      { checks: [], details: [`the design cites ${LOCAL_ID}`], gate: "approval", ok: false, summary: LOCAL_ID },
      { checks: [], details: [`${LOCAL_ID}-2 was named`], gate: "review", ok: false, summary: "no verdict" },
    ],
    stage: "design",
    treeHash: "f",
  };
  const hidden = [
    { details: ["the design cites <local id>"], summary: "<local id>" },
    { details: ["<local id> was named"], summary: "no verdict" },
  ];

  test.each([
    ["a failed attempt", (record: TaskRecord) => recordFailure(record, attempt, 3)],
    ["a waiting stage", (record: TaskRecord) => recordWaiting(record, attempt)],
  ])("are hidden in %s", (_name, write) => {
    const written = write(active());

    expect(JSON.stringify(written)).not.toContain("local:");
    expect(written.lastFailure?.gates).toMatchObject(hidden);
  });
});

describe("amend", () => {
  test("re-freezes the hashes and records the reason with every hash", () => {
    const locks = { "src/locked.ts": "9".repeat(64) };
    const tests = { "src/b.test.ts": "8".repeat(64) };
    const change = {
      contractHash: "d".repeat(64),
      gatesHash: "e".repeat(64),
      lockHashes: locks,
      reason: "  Scope grew  ",
      stageTestHashes: tests,
    };
    const amended = amend(active(), amendment(change), LATER);

    expect(amended).toMatchObject({
      base: BASE,
      contractHash: "d".repeat(64),
      gatesHash: "e".repeat(64),
      lockHashes: locks,
      stageTestHashes: tests,
      status: "active",
    });
    const digests = `locks ${sha256Hex(stableStringify(locks))}, tests ${sha256Hex(stableStringify(tests))}`;
    expect(amended.history.at(-1)).toMatchObject({
      at: LATER,
      detail: `Scope grew (contract ${"d".repeat(64)}, gates ${"e".repeat(64)}, ${digests})`,
      type: "amended",
    });
  });

  test("withdraws only the approvals of the amended stage and records a moved base", () => {
    const both = approve(approve(active(), approved("design"), AT), approved("implement"), AT);
    const moved = "b".repeat(40);

    const amended = amend(both, amendment({ base: moved, stage: "implement" }), LATER);

    expect(amended.approvals).toEqual([{ at: AT, ...approved("design") }]);
    expect(amended.base).toBe(moved);
    expect(amended.history.at(-1)?.detail).toEndWith(`, base ${BASE} -> ${moved})`);
  });

  test("refuses to move the base of a task that has not started", () => {
    const error = exitFrom(() => amend(withStatus("ready"), amendment({ base: "b".repeat(40) }), AT));

    expect(error.message).toBe('Cannot move the base of task "task": it is ready, not active or blocked');
    const done = exitFrom(() => amend(withStatus("done"), amendment({ base: "b".repeat(40) }), AT));
    expect(done.message).toBe('Cannot move the base of task "task": it is done, not active or blocked');
  });

  test.each<TaskStatus>(["draft", "ready", "blocked", "done"])("is allowed for a %s task", (status) => {
    expect(amend(withStatus(status), amendment(), AT).status).toBe(status);
  });

  test("requires a reason", () => {
    expect(exitFrom(() => amend(active(), amendment({ reason: "  " }), AT)).hint).toBe("Pass --reason <text>");
  });
});

describe("amendedValues", () => {
  const LOCKS_DIGEST = sha256Hex(stableStringify(LOCKS));

  function amendedEvent(change: Partial<Amendment> = {}): HistoryEvent {
    const event = amend(
      active(),
      amendment({ lockHashes: LOCKS, reason: "Scope (grew), again", ...change }),
      LATER,
    ).history.at(-1);
    if (event === undefined) throw new Error("amend recorded no event");
    return event;
  }

  test("reads the hashes that amend wrote, with a moved base", () => {
    const moved = "b".repeat(40);

    expect(amendedValues(amendedEvent())).toEqual({
      base: null,
      contractHash: CONTRACT_HASH,
      gatesHash: GATES_HASH,
      locksDigest: LOCKS_DIGEST,
    });
    expect(amendedValues(amendedEvent({ base: moved }))?.base).toEqual({ from: BASE, to: moved });
    expect(frozenDigest(LOCKS)).toBe(LOCKS_DIGEST);
  });

  test("tells a record without a gates hash from a release that wrote none", () => {
    const tests = sha256Hex(stableStringify(TESTS));
    const older = `Why (contract ${CONTRACT_HASH}, locks ${LOCKS_DIGEST}, tests ${tests})`;

    expect(amendedValues(amendedEvent({ gatesHash: null }))?.gatesHash).toBeNull();
    expect(amendedValues({ at: LATER, by: null, detail: older, stage: null, type: "amended" })).toEqual({
      base: null,
      contractHash: CONTRACT_HASH,
      gatesHash: undefined,
      locksDigest: LOCKS_DIGEST,
    });
  });

  test("reads nothing from another event or a detail that it cannot parse", () => {
    const event = amendedEvent();

    expect(amendedValues({ ...event, type: "started" })).toBeNull();
    expect(amendedValues({ ...event, detail: "Why (contract nothing)" })).toBeNull();
    expect(amendedValues({ ...event, detail: null })).toBeNull();
  });

  test("reads the reason and the tests digest that a signed contract decision covers", () => {
    const event = amendedEvent({ base: "b".repeat(40) });

    expect(amendedText(event)).toEqual({
      reason: "Scope (grew), again",
      testsDigest: sha256Hex(stableStringify(TESTS)),
    });
    expect(amendedText({ ...event, type: "started" })).toBeNull();
    expect(amendedText({ ...event, detail: "Why" })).toBeNull();
  });
});

describe("signatures", () => {
  const ENTRY: SignatureEntry = {
    at: LATER,
    kind: "stage",
    payload: "{}\n",
    signature: "sig",
    signer: "a@example.test",
  };

  function stored(record: TaskRecord): Record<string, unknown> {
    return JSON.parse(stableStringify(record)) as Record<string, unknown>;
  }

  test("appends an entry and keeps the list in the order of time", () => {
    const earlier = { ...ENTRY, at: AT, kind: "answer" as const };
    const signed = withSignature(withSignature(active(), ENTRY), earlier);

    expect(signed.signatures).toEqual([earlier, ENTRY]);
    expect("signatures" in active()).toBe(false);
  });

  test("reads a record with signatures, and a record without them or with an empty list as before", () => {
    const record = active();

    expect(parseRecord("task", stored(withSignature(record, ENTRY))).signatures).toEqual([ENTRY]);
    expect("signatures" in parseRecord("task", stored(record))).toBe(false);
    expect("signatures" in parseRecord("task", { ...stored(record), signatures: [] })).toBe(false);
    expect(stableStringify(parseRecord("task", stored(record)))).toBe(stableStringify(record));
  });

  test.each([
    [{ ...ENTRY, kind: "config" }, "signatures[0].kind must be one of stage, answer, contract"],
    [{ ...ENTRY, key: "x" }, 'signatures[0] has unknown key "key"'],
    [{ ...ENTRY, payload: 1 }, "signatures[0].payload must be a string"],
  ])("rejects the entry %j", (entry, message) => {
    expect(exitFrom(() => parseRecord("task", { ...stored(active()), signatures: [entry] })).message).toContain(
      message,
    );
  });
});

describe("block and resolve", () => {
  test("records the question, then the answer as a note, and resets attempts", () => {
    const blocked = block(recordFailure(active(), failure("implement"), 3), "Which API version?", LATER);
    const resolved = resolve(blocked, "Use v2", LATER);

    expect(blocked).toMatchObject({ question: "Which API version?", status: "blocked" });
    expect(resolved).toMatchObject({ attempts: 0, question: null, status: "active" });
    expect(resolved.notes).toEqual([{ at: LATER, promoted: true, text: "Use v2" }]);
    expect(resolved.history.slice(-2).map((event) => [event.type, event.detail])).toEqual([
      ["blocked", "Which API version?"],
      ["resolved", "Use v2"],
    ]);
  });

  test("requires a question and an answer", () => {
    const blocked = exitFrom(() => block(active(), "", AT));
    expect(blocked.message).toBe("Blocking a task needs a question for a person");
    expect(blocked.hint).toBe("Run 'ari task task --block <question>'");
    expect(exitFrom(() => resolve(withStatus("blocked"), " ", AT)).hint).toBe("Pass --answer <text>");
  });
});

describe("approve", () => {
  test("records who approved which stage", () => {
    const record = approve(active(), approved("design"), LATER);

    expect(record.approvals).toEqual([{ at: LATER, ...approved("design") }]);
    expect(record.history.at(-1)).toEqual({ at: LATER, by: "Ice", detail: null, stage: "design", type: "approved" });
  });
});

describe("addNote", () => {
  test("adds trimmed notes in any status, including done", () => {
    const noted = addNote(withStatus("done"), "  Cache keys include the profile  ", LATER);

    expect(noted.notes).toEqual([{ at: LATER, promoted: false, text: "Cache keys include the profile" }]);
  });

  test("rejects an empty note", () => {
    expect(exitFrom(() => addNote(active(), "\n", AT)).message).toBe("A note needs text");
  });
});

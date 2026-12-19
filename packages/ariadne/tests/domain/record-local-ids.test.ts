import { describe, expect, test } from "bun:test";
import { deepFreeze } from "../../src/domain/freeze";
import { localIndex, redactLocal } from "../../src/domain/local-echo";
import { escalationOf, questionDetail, reviewSummary, reviewSummaryKind } from "../../src/domain/outcomes";
import {
  block,
  markReady,
  newRecord,
  recordFailure,
  recordStageSuccess,
  recordWaiting,
  start,
} from "../../src/domain/record";
import type { CheckEvidence, FailedAttempt, GateResult, StageEvidence, TaskRecord } from "../../src/domain/types";

const AT = "2026-11-29T10:00:00.000Z";
const LATER = "2026-11-29T11:00:00.000Z";
const BASE = "a".repeat(40);
const OUTPUT_HASH = "9".repeat(64);
const DURATION_MS = 1234;
const BUDGET = 3;
const FROZEN = { contractHash: "c".repeat(64), gatesHash: "7".repeat(64), lockHashes: {}, stageTestHashes: {} };
const LOCAL_ID = "local:0123456789ab";
const ENTRY = { id: LOCAL_ID, text: "The build cache answers on cache9.corp.internal port 6432" };
const COMMAND = "bun test tests/cache.test.ts";

const redact = (text: string): string => redactLocal(text, localIndex([ENTRY], []));

function active(): TaskRecord {
  return deepFreeze(start(markReady(newRecord("task", AT), AT), BASE, FROZEN, AT));
}

function check(outputTail: string): CheckEvidence {
  return {
    command: COMMAND,
    durationMs: DURATION_MS,
    exitCode: 1,
    expect: "pass",
    name: "cache",
    ok: false,
    outputSha256: OUTPUT_HASH,
    outputTail,
    timedOut: false,
  };
}

function leaking(ok: boolean): GateResult[] {
  return [
    {
      checks: [check(`error: cannot reach cache9.corp.internal (see ${LOCAL_ID})`)],
      details: ["cache: failed on cache9.corp.internal; see LOCAL:0123456789AB"],
      gate: "checks",
      ok,
      summary: "0 of 1 checks passed on cache9.corp.internal",
    },
  ];
}

function attempt(gates: GateResult[]): FailedAttempt {
  return { at: LATER, gates, stage: "implement", treeHash: "f" };
}

function redacted(ok: boolean): GateResult {
  return {
    checks: [check("error: cannot reach <local text> (see <local id>)")],
    details: ["cache: failed on <local text>; see <local id>"],
    gate: "checks",
    ok,
    summary: "0 of 1 checks passed on <local text>",
  };
}

describe("record text is redacted with the local tier", () => {
  test("recordFailure and recordWaiting redact summaries, details and output tails, and keep command, exit code and hash", () => {
    expect(recordFailure(active(), attempt(leaking(false)), BUDGET, redact).lastFailure?.gates).toEqual([
      redacted(false),
    ]);
    expect(recordWaiting(active(), attempt(leaking(false)), redact).lastFailure?.gates).toEqual([redacted(false)]);
  });

  test("recordStageSuccess redacts the evidence it appends", () => {
    const evidence: StageEvidence = {
      at: LATER,
      gates: leaking(true),
      stage: "implement",
      testHashes: {},
      treeHash: "t",
    };
    const record = recordStageSuccess(active(), evidence, 2, {}, redact);
    expect(record.evidence[0]?.gates).toEqual([redacted(true)]);
    expect(record.evidence[0]?.at).toBe(LATER);
  });

  test("without a tier, a local id in an output tail is still hidden, in any letter case", () => {
    const gates = [
      { ...leaking(false)[0], checks: [check("see LOCAL:0123456789AB and local:0123456789ab-2")] },
    ] as GateResult[];
    const recorded = recordFailure(active(), attempt(gates), BUDGET).lastFailure?.gates[0];
    expect(recorded?.checks[0]?.outputTail).toBe("see <local id> and <local id>");
    expect(recorded?.details).toEqual(["cache: failed on cache9.corp.internal; see <local id>"]);
  });

  test("a composed or escalated question is redacted in the record and its history", () => {
    const question = `Task "task" ended unavailable in 3 runs in a row (cannot reach cache9.corp.internal). Answer once it is fixed.`;
    const record = block(active(), question, LATER, "run", redact);
    const expected = `Task "task" ended unavailable in 3 runs in a row (cannot reach <local text>). Answer once it is fixed.`;
    expect(record.question).toBe(expected);
    expect(record.history.at(-1)).toMatchObject({ by: "run", detail: expected, type: "blocked" });
  });

  test("the review summary and the question detail that classify a stage survive redaction", () => {
    const summary = reviewSummary("claude", "escalated");
    const gates: GateResult[] = [
      {
        checks: [],
        details: [questionDetail(`Should the tests keep using ${LOCAL_ID} on cache9.corp.internal?`)],
        gate: "review",
        ok: false,
        summary,
      },
    ];
    const recorded = recordWaiting(active(), attempt(gates), redact).lastFailure?.gates ?? [];
    expect(reviewSummaryKind(recorded[0]?.summary ?? "")).toBe("escalated");
    expect(escalationOf(recorded)?.question).toBe("Should the tests keep using <local id> on <local text>?");
  });
});

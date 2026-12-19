import { describe, expect, test } from "bun:test";
import { deepFreeze } from "../../src/domain/freeze";
import { localIndex, redactLocal } from "../../src/domain/local-echo";
import { withoutLocalIds } from "../../src/domain/quote";
import {
  block,
  markReady,
  newRecord,
  recordFailure,
  recordStageSuccess,
  recordWaiting,
  start,
  withPrivateRedaction,
} from "../../src/domain/record";
import type { CheckEvidence, FailedAttempt, GateResult, StageEvidence, TaskRecord } from "../../src/domain/types";

const AT = "2026-11-29T10:00:00.000Z";
const LATER = "2026-11-29T11:00:00.000Z";
const BASE = "a".repeat(40);
const OUTPUT_HASH = "9".repeat(64);
const DURATION_MS = 1234;
const BUDGET = 3;
const FROZEN = { contractHash: "c".repeat(64), gatesHash: "7".repeat(64), lockHashes: {}, stageTestHashes: {} };
const COMMAND = "bun test tests/deploy.test.ts";
const GITHUB_TOKEN = ["gh", "p_", "A".repeat(36)].join("");
const LOCAL_ID = "local:0123456789ab";
const LOCAL_ENTRY = { id: LOCAL_ID, text: "The build cache answers on cache9.corp.internal port 6432" };
const KEY_LINE_CHARS = 64;
const KEY_BODY = Array.from({ length: 4 }, (_, line) =>
  Buffer.from(`fake-key-material-line-${line}-`.repeat(3)).toString("base64").slice(0, KEY_LINE_CHARS),
);
const KEY_LABEL = ["OPENSSH", "PRIVATE", "KEY-----"].join(" ");
const KEY_BLOCK = [`-----BEGIN ${KEY_LABEL}`, ...KEY_BODY, `-----END ${KEY_LABEL}`].join("\n");
const KEY_END = `-----END ${KEY_LABEL}`;
const LOG_PREFIXES = ["web-1  | ", "web-12 | ", "web-1  | "];
const CUT_TAILS: readonly (readonly [string, string])[] = [
  [
    [...KEY_BODY.slice(1).map((line) => `    ${line}`), `    ${KEY_END}`, "  port: 443"].join("\n"),
    "    <redacted token>\n  port: 443",
  ],
  [
    [...KEY_BODY.slice(1).map((line, index) => `${LOG_PREFIXES[index] ?? ""}${line}`), `web-1  | ${KEY_END}`].join(
      "\n",
    ),
    "web-1  | <redacted token>",
  ],
  [`${KEY_BODY.slice(1).join("\\n")}\\n${KEY_END}\\n", "client_id": "1"}`, '<redacted token>\\n", "client_id": "1"}'],
];

const committed = withPrivateRedaction(withoutLocalIds);
const localThenPrivate = withPrivateRedaction((text) => redactLocal(text, localIndex([LOCAL_ENTRY], [])));

function active(): TaskRecord {
  return deepFreeze(start(markReady(newRecord("task", AT), AT), BASE, FROZEN, AT));
}

function check(outputTail: string): CheckEvidence {
  return {
    command: COMMAND,
    durationMs: DURATION_MS,
    exitCode: 1,
    expect: "pass",
    name: "deploy",
    ok: false,
    outputSha256: OUTPUT_HASH,
    outputTail,
    timedOut: false,
  };
}

function leaking(ok: boolean): GateResult[] {
  return [
    {
      checks: [check(`error: token=${GITHUB_TOKEN} rejected for /Users/alice/repo (${LOCAL_ID})`)],
      details: ["deploy: failed as alice@acme.io on 10.20.30.40"],
      gate: "checks",
      ok,
      summary: "0 of 1 checks passed on build-7.corp.internal",
    },
  ];
}

function redacted(ok: boolean): GateResult {
  return {
    checks: [check("error: token=<redacted token> rejected for ~/repo (<local id>)")],
    details: ["deploy: failed as <redacted email> on <redacted ip-address>"],
    gate: "checks",
    ok,
    summary: "0 of 1 checks passed on <redacted internal-host>",
  };
}

function attempt(gates: GateResult[]): FailedAttempt {
  return { at: LATER, gates, stage: "implement", treeHash: "f" };
}

function evidence(gates: GateResult[]): StageEvidence {
  return { at: LATER, gates, stage: "implement", testHashes: {}, treeHash: "t" };
}

describe("record text is redacted of private data after the local redaction", () => {
  test("recordFailure and recordWaiting redact summaries, details and output tails and keep command, exit code and hash", () => {
    expect(recordFailure(active(), attempt(leaking(false)), BUDGET, committed).lastFailure?.gates).toEqual([
      redacted(false),
    ]);
    expect(recordWaiting(active(), attempt(leaking(false)), committed).lastFailure?.gates).toEqual([redacted(false)]);
  });

  test("recordStageSuccess redacts the evidence it appends", () => {
    const record = recordStageSuccess(active(), evidence(leaking(true)), 2, {}, committed);
    expect(record.evidence[0]?.gates).toEqual([redacted(true)]);
    expect(record.evidence[0]?.at).toBe(LATER);
  });

  test("block redacts the question and its history detail", () => {
    const question = `Should CI keep token=${GITHUB_TOKEN} in /home/alice/ci?`;
    const record = block(active(), question, LATER, "run", committed);
    const expected = "Should CI keep token=<redacted token> in ~/ci?";
    expect(record.question).toBe(expected);
    expect(record.history.at(-1)).toMatchObject({ by: "run", detail: expected, type: "blocked" });
  });

  test("a caller's local redaction followed by the private one hides both, and a second pass changes nothing", () => {
    const gates = [
      { ...leaking(false)[0], summary: "0 of 1 checks passed on cache9.corp.internal and build-7.corp.internal" },
    ] as GateResult[];
    const recorded = recordFailure(active(), attempt(gates), BUDGET, localThenPrivate).lastFailure?.gates ?? [];
    expect(recorded[0]?.summary).toBe("0 of 1 checks passed on <local text> and <redacted internal-host>");
    expect(recordFailure(active(), attempt(recorded), BUDGET, committed).lastFailure?.gates).toEqual(recorded);
  });

  test("a private key block in an output tail or a question is recorded as one redaction, body included", () => {
    const gates = [{ ...leaking(false)[0], checks: [check(`$ cat deploy.key\n${KEY_BLOCK}\nexit 1`)] }] as GateResult[];
    const recorded = recordFailure(active(), attempt(gates), BUDGET, committed).lastFailure?.gates ?? [];
    expect(recorded[0]?.checks[0]?.outputTail).toBe("$ cat deploy.key\n<redacted token>\nexit 1");

    const cut = [...KEY_BODY.slice(1), `-----END ${KEY_LABEL}`, "exit 1"].join("\n");
    const tail = recordFailure(
      active(),
      attempt([{ ...leaking(false)[0], checks: [check(cut)] }] as GateResult[]),
      BUDGET,
      committed,
    );
    expect(tail.lastFailure?.gates[0]?.checks[0]?.outputTail).toBe("<redacted token>\nexit 1");

    const asked = block(active(), `Is this deploy key still valid?\n${KEY_BLOCK}`, LATER, "run", committed);
    expect(asked.question).toBe("Is this deploy key still valid?\n<redacted token>");
    for (const line of KEY_BODY) expect(JSON.stringify(asked)).not.toContain(line);
  });

  test("an output tail that starts inside an indented, log-prefixed or JSON-escaped key keeps no key line", () => {
    for (const [tail, expected] of CUT_TAILS) {
      const gates = [{ ...leaking(false)[0], checks: [check(tail)] }] as GateResult[];
      const recorded = recordFailure(active(), attempt(gates), BUDGET, committed).lastFailure?.gates[0]?.checks[0];
      expect(recorded?.outputTail).toBe(expected);
      for (const line of KEY_BODY) expect(JSON.stringify(recorded)).not.toContain(line);
    }
  });

  test("text without private data is recorded byte for byte", () => {
    const clean: GateResult[] = [
      {
        checks: [check("expected 2, got 3 at src/app.ts:12")],
        details: ["AC-1: the check failed"],
        gate: "checks",
        ok: false,
        summary: "0 of 1 checks passed",
      },
    ];
    expect(recordFailure(active(), attempt(clean), BUDGET, localThenPrivate).lastFailure?.gates).toEqual(clean);
  });
});

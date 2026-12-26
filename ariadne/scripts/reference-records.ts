import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Json = Record<string, unknown>;
type Step = { args: unknown[]; name: string };
type Asked = { at: string; id: string; steps: Step[] };
type Move = (record: Json, ...args: unknown[]) => Json;

const LOCAL_ID = "local:0123456789ab";
const AT = "2026-01-05T10:00:00.000Z";
const LATER = "2026-01-06T11:30:00.000Z";
const HEX_PER_HASH = 64;
const HEX_PER_COMMIT = 40;

const record = () => loadSource("domain/record.ts");
const schema = () => loadSource("services/record-schema.ts");
const json = () => loadSource("domain/json.ts");
const hash = async () => (await loadSource("domain/hash.ts")).sha256Hex as (text: string | Uint8Array) => string;

async function moves(): Promise<Record<string, Move>> {
  const r = await record();
  return {
    amend: r.amend,
    approve: r.approve,
    block: r.block,
    failure: r.recordFailure,
    note: r.addNote,
    promoted: r.markNotesPromoted,
    ready: r.markReady,
    resolve: r.resolve,
    signature: r.withSignature,
    start: r.start,
    stats: r.withJournalStats,
    success: r.recordStageSuccess,
    unpromoted: r.unmarkNotesPromoted,
    used: r.withKnowledgeUsed,
    waiting: r.recordWaiting,
  };
}

function changes(before: Json, after: Json): Json {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])),
  );
}

async function handMadeRecords(): Promise<Json[]> {
  const { addNote, approve, markReady, newRecord, recordFailure, recordStageSuccess, start, withSignature } =
    await record();
  const { stableStringify } = await json();
  const check = {
    command: "bun test",
    durationMs: 1234,
    exitCode: 0,
    expect: "pass",
    name: "unit",
    ok: true,
    outputSha256: "9".repeat(HEX_PER_HASH),
    outputTail: `1 pass\n${LOCAL_ID}\n`,
    timedOut: false,
  };
  const gates = [
    { checks: [check], details: ["1 of 1"], gate: "checks", ok: true, summary: `see ${LOCAL_ID}` },
    { checks: [], details: [], gate: "approval", ok: true, summary: "approved" },
  ];
  const tests = {
    "10": "1".repeat(HEX_PER_HASH),
    "9": "2".repeat(HEX_PER_HASH),
    "src/ż.test.ts": "3".repeat(HEX_PER_HASH),
  };
  const frozen = {
    contractHash: "c".repeat(HEX_PER_HASH),
    gatesHash: "7".repeat(HEX_PER_HASH),
    lockHashes: { "src/a.lock": "4".repeat(HEX_PER_HASH) },
    stageTestHashes: tests,
  };
  const treeHash = "5".repeat(HEX_PER_COMMIT);
  const design = ".ari/designs/signed.md";
  const signature = (kind: string, at: string) => ({
    at,
    kind,
    payload: stableStringify({ at, index: 0, kind, signer: "ari@example.test", stage: "design", version: 1 }),
    signature: `-----BEGIN SSH SIGNATURE-----\n${"QUJD".repeat(HEX_PER_COMMIT)}\n-----END SSH SIGNATURE-----\n`,
    signer: "ari@example.test",
  });
  const started = start(markReady(newRecord("signed", AT), AT), "a".repeat(HEX_PER_COMMIT), frozen, AT);
  const approved = approve(
    started,
    { artifactHashes: { [design]: "6".repeat(HEX_PER_HASH) }, by: "Ada", stage: "design", treeHash },
    LATER,
  );
  const failed = recordFailure(approved, { at: LATER, gates, stage: "design", treeHash }, 3);
  const noted = addNote(addNote(failed, "Zażółć 🦊", LATER), "from the run", LATER, "run");
  const done = recordStageSuccess(noted, { at: LATER, gates, stage: "design", testHashes: tests, treeHash }, 1, {});
  const signed = withSignature(withSignature(done, signature("stage", LATER)), signature("contract", AT));
  const { gatesHash: _dropped, ...older } = JSON.parse(stableStringify(done));
  const oldApproval = { at: AT, by: "Ada", stage: "design" };
  return [newRecord("draft", AT), started, done, signed, older, { ...older, approvals: [oldApproval], signatures: [] }];
}

export const recordQueries: Record<string, Query> = {
  "amended-details": async () => {
    const { amendedText, amendedValues } = await record();
    return inputLines(([type, detail]: [string, string | null]) => {
      const event = { at: "", by: null, detail, stage: null, type };
      const values = amendedValues(event);
      const gates = values === null ? "none" : values.gatesHash === undefined ? "absent" : `${values.gatesHash}`;
      return `${gates} ${JSON.stringify(values)} ${JSON.stringify(amendedText(event))}`;
    });
  },
  corpus: async () => {
    const { parseRecord } = await schema();
    const { stableStringify } = await json();
    const { DEFAULT_CONFIG } = await loadSource("domain/config.ts");
    const { hashContract, parseContract } = await loadSource("domain/contract.ts");
    const { parseEntry, serialiseEntry } = await loadSource("domain/knowledge.ts");
    const sha256Hex = await hash();
    return inputLines((path: string) => {
      const bytes = readFileSync(path);
      const text = bytes.toString("utf8");
      const id = basename(path).replace(/\.(?:json|md)$/, "");
      const shown = () => {
        if (path.endsWith(".json")) return stableStringify(parseRecord(id, JSON.parse(text)));
        if (path.includes("/knowledge/")) {
          const entry = parseEntry(id, text);
          return `${JSON.stringify(entry)}${serialiseEntry(entry)}`;
        }
        return `${hashContract(text)}${JSON.stringify(parseContract(id, text, DEFAULT_CONFIG))}`;
      };
      return `${sha256Hex(bytes)} ${sha256Hex(outcome(shown))}`;
    });
  },
  "hand-made-records": async () => {
    const { parseRecord } = await schema();
    const { stableStringify } = await json();
    const sha256Hex = await hash();
    const records = await handMadeRecords();
    return records
      .map((made) => {
        const text = stableStringify(made);
        const read = stableStringify(parseRecord(made.id, JSON.parse(text)));
        return `${JSON.stringify(text)} ${sha256Hex(text)} ${sha256Hex(read)} ${read === text}`;
      })
      .join("\n");
  },
  "journal-events": async () => {
    const { parseJournalEvent } = await schema();
    return inputLines((text: string) => outcome(() => parseJournalEvent(JSON.parse(text))));
  },
  "record-steps": async () => {
    const { blockedByRun, changesAfterDone, isUntouched, newRecord } = await record();
    const { stableStringify } = await json();
    const sha256Hex = await hash();
    const known = await moves();
    return inputLines(({ at, id, steps }: Asked) => {
      let current = newRecord(id, at);
      const lines = steps.map(({ args, name }) => {
        const before = current;
        return outcome(() => {
          current = (known[name] as Move)(current, ...args);
          return changes(before, current);
        });
      });
      const facts = [isUntouched(current), blockedByRun(current), changesAfterDone(current).length].join(" ");
      return `${lines.join("\n")}\n${facts} ${sha256Hex(stableStringify(current))}`;
    });
  },
  "record-values": async () => {
    const { parseRecord } = await schema();
    const { stableStringify } = await json();
    const sha256Hex = await hash();
    return inputLines(([id, text]: [string, string]) =>
      outcome(() => sha256Hex(stableStringify(parseRecord(id, JSON.parse(text))))),
    );
  },
};

import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { stableLine } from "../../domain/json";
import { amendedText, amendedValues } from "../../domain/record";
import type { Approval, DecisionKind, HistoryEvent, HistoryType, SignatureEntry, TaskRecord } from "../../domain/types";
import { readNonNegativeInteger, readNullableString, readObject, ValidationError } from "../../domain/validate";

export type InForce = Pick<TaskRecord, "base" | "contractHash" | "gatesHash">;
export type MatchOptions = { approval?: Approval; inForce?: InForce | null };

type Fields = Record<string, unknown>;
type Check = readonly [field: string, expected: unknown];

export const DECISION_EVENTS: Record<DecisionKind, HistoryType> = {
  answer: "resolved",
  contract: "amended",
  stage: "approved",
};

const PAYLOAD_VERSION = 1;
const IDENTITY_KEYS = ["v", "kind", "task", "created", "index", "at", "signer", "by"];
const COMMON_KEYS = [...IDENTITY_KEYS, "base", "contractHash", "gatesHash"];
const KIND_KEYS: Record<DecisionKind, readonly string[]> = {
  answer: ["blockedAt", "questionSha256", "answerSha256"],
  contract: ["reasonSha256", "locksDigest", "testsDigest", "previousBase", "previousContractHash", "previousGatesHash"],
  stage: ["stage", "treeHash", "artifactHashes"],
};
const STARTED: HistoryType = "started";
const PAYLOAD_FIELD = "payload";
const INDEX_FIELD = "index";

export function decisionPayload(record: TaskRecord, kind: DecisionKind, signer: string, prior: TaskRecord): string {
  const index = record.history.length - 1;
  const event = record.history[index];
  if (event === undefined || event.type !== DECISION_EVENTS[kind]) {
    throw new Error(`The newest event of task "${record.id}" is not a ${kind} decision`);
  }
  const approval = kind === "stage" ? record.approvals.at(-1) : undefined;
  const fields: Fields = {
    ...commonFields(record, kind, index, event, signer),
    ...inForceOf(record),
    ...kindFields(record, kind, index, event, approval),
    ...(kind === "contract" ? previousFields(prior) : {}),
  };
  return stableLine(fields);
}

export function inForceOf({ base, contractHash, gatesHash }: InForce): InForce {
  return { base, contractHash, gatesHash };
}

export function priorInForce(entry: SignatureEntry): InForce | null {
  const fields = entry.kind === "contract" ? parsedPayload(entry)?.fields : undefined;
  if (fields === undefined) return null;
  try {
    return {
      base: readNullableString(fields.previousBase, "previousBase"),
      contractHash: readNullableString(fields.previousContractHash, "previousContractHash"),
      gatesHash: readNullableString(fields.previousGatesHash, "previousGatesHash"),
    };
  } catch (error) {
    if (error instanceof ValidationError) return null;
    throw error;
  }
}

export function startIndex(history: readonly HistoryEvent[]): number {
  return history.findIndex((event) => event.type === STARTED);
}

export function payloadIndex(entry: SignatureEntry): number | null {
  return parsedPayload(entry)?.index ?? null;
}

export function decisionKindOf(type: HistoryType): DecisionKind | null {
  const kinds = Object.entries(DECISION_EVENTS) as [DecisionKind, HistoryType][];
  return kinds.find(([, event]) => event === type)?.[0] ?? null;
}

export function matchProblems(entry: SignatureEntry, record: TaskRecord, options: MatchOptions = {}): string[] {
  const payload = parsedPayload(entry);
  if (payload === null) return [PAYLOAD_FIELD];
  const { fields, index } = payload;
  const event = record.history[index];
  const identity: Check[] = [
    ["v", PAYLOAD_VERSION],
    ["kind", entry.kind],
    ["task", record.id],
    ["created", record.history[0]?.at ?? null],
    ["at", entry.at],
    ["signer", entry.signer],
  ];
  if (event === undefined || event.type !== DECISION_EVENTS[entry.kind]) {
    return differing(fields, [...identity, [INDEX_FIELD, undefined]]);
  }
  const checks: Check[] = [
    ...identity,
    ["at", event.at],
    ["by", event.by],
    ...kindChecks(record, entry.kind, index, event, options),
    ...(entry.kind === "contract" ? priorChecks(record.history, index) : []),
    ...inForceChecks(options.inForce),
  ];
  return differing(fields, checks);
}

function commonFields(
  record: TaskRecord,
  kind: DecisionKind,
  index: number,
  event: HistoryEvent,
  signer: string,
): Fields {
  const created = record.history[0]?.at ?? null;
  return { at: event.at, by: event.by, created, index, kind, signer, task: record.id, v: PAYLOAD_VERSION };
}

function kindFields(
  record: TaskRecord,
  kind: DecisionKind,
  index: number,
  event: HistoryEvent,
  approval: Approval | undefined,
): Fields {
  return Object.fromEntries(kindChecks(record, kind, index, event, { approval }));
}

function previousFields(prior: TaskRecord): Fields {
  return { previousBase: prior.base, previousContractHash: prior.contractHash, previousGatesHash: prior.gatesHash };
}

function kindChecks(
  record: TaskRecord,
  kind: DecisionKind,
  index: number,
  event: HistoryEvent,
  { approval }: MatchOptions,
): Check[] {
  switch (kind) {
    case "stage": {
      const reviewed: Check[] =
        approval === undefined
          ? []
          : [
              ["treeHash", approval.treeHash],
              ["artifactHashes", approval.artifactHashes],
            ];
      return [["stage", event.stage], ...reviewed];
    }
    case "answer": {
      const blocked = record.history.slice(0, index).findLast((candidate) => candidate.type === "blocked");
      return [
        ["blockedAt", blocked?.at ?? null],
        ["questionSha256", blocked === undefined ? null : sha256Hex(blocked.detail ?? "")],
        ["answerSha256", sha256Hex(event.detail ?? "")],
      ];
    }
    case "contract":
      return contractChecks(record, index, event);
  }
}

function contractChecks(record: TaskRecord, index: number, event: HistoryEvent): Check[] {
  const values = amendedValues(event);
  const text = amendedText(event);
  if (values === null || text === null) return [["reasonSha256", undefined]];
  const gates: Check[] = values.gatesHash === undefined ? [] : [["gatesHash", values.gatesHash]];
  return [
    ["reasonSha256", sha256Hex(text.reason)],
    ["contractHash", values.contractHash],
    ...gates,
    ["locksDigest", values.locksDigest],
    ["testsDigest", text.testsDigest],
    ...baseChecks(record, index, values.base),
  ];
}

function baseChecks(record: TaskRecord, index: number, moved: { from: string | null; to: string } | null): Check[] {
  if (moved !== null) {
    return [
      ["previousBase", moved.from],
      ["base", moved.to],
    ];
  }
  if (index !== record.history.length - 1) return [];
  return [
    ["previousBase", record.base],
    ["base", record.base],
  ];
}

function priorChecks(history: readonly HistoryEvent[], index: number): Check[] {
  const prior = history.slice(0, index).findLastIndex((event) => event.type === DECISION_EVENTS.contract);
  const event = history[prior];
  const start = startIndex(history);
  if (event === undefined || (prior < start && start < index)) return [];
  const values = amendedValues(event);
  if (values === null) return [];
  const gates: Check[] = values.gatesHash === undefined ? [] : [["previousGatesHash", values.gatesHash]];
  return [["previousContractHash", values.contractHash], ...gates];
}

function inForceChecks(inForce: InForce | null | undefined): Check[] {
  if (inForce === null || inForce === undefined) return [];
  return [
    ["base", inForce.base],
    ["contractHash", inForce.contractHash],
    ["gatesHash", inForce.gatesHash],
  ];
}

function differing(fields: Fields, checks: readonly Check[]): string[] {
  const names = checks.filter(([field, expected]) => !same(fields[field], expected)).map(([field]) => field);
  return [...new Set(names)].sort(compareStrings);
}

function same(left: unknown, right: unknown): boolean {
  return left !== undefined && right !== undefined && stableLine(left) === stableLine(right);
}

function parsedPayload(entry: SignatureEntry): { fields: Fields; index: number } | null {
  try {
    const value: unknown = JSON.parse(entry.payload);
    const fields = readObject(value, PAYLOAD_FIELD, [...COMMON_KEYS, ...KIND_KEYS[entry.kind]]);
    const index = readNonNegativeInteger(fields.index, INDEX_FIELD);
    return stableLine(fields) === entry.payload ? { fields, index } : null;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ValidationError) return null;
    throw error;
  }
}

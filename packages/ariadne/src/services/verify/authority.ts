import { acceptCommand } from "../../domain/commands";
import { compareStrings } from "../../domain/compare";
import { hashContract } from "../../domain/contract";
import { stableStringify } from "../../domain/json";
import { type AmendedValues, amendedValues, frozenDigest } from "../../domain/record";
import type { TaskRecord } from "../../domain/types";
import type { TaskCommits } from "../task-history";
import { type BaseRange, type ProvenBase, provenBase } from "./base";
import { DONE, inRange, type VerifyContext, type VerifyWindow } from "./context";
import {
  contractAt,
  type RecordVersion,
  recordAt,
  recordVersions,
  sameIncarnation,
  shortCommit,
} from "./record-history";
import { isOccupying } from "./selection";

export type Authority = { record: TaskRecord; commit: string };
export type Frozen = {
  base: string | null;
  contractHash: string | null;
  gatesHash: string | null;
  lockHashes: Record<string, string>;
  locksDigest: string;
  amended: boolean;
  acceptedContracts: string[];
};
export type TaskHistory = {
  versions: RecordVersion[];
  forkRecord: TaskRecord | null;
  authority: Authority | null;
  started: RecordVersion | null;
  finish: RecordVersion | null;
  settled: Authority | null;
  commits: TaskCommits | null;
  frozen: Frozen;
  base: ProvenBase;
};

type FrozenField = "base" | "contractHash" | "gatesHash" | "lockHashes";

export const CONTRACT_CHANGED =
  "the contract changed after the start or the last accepted change froze it; a done contract must not change";
const NO_FROZEN_CONTRACT = "the record has no frozen contract hash";
const MUTABLE_FIELDS: ReadonlySet<string> = new Set(["notes", "journalStats", "knowledgeUsed"]);
const FROZEN_FIELDS: readonly FrozenField[] = ["base", "contractHash", "gatesHash", "lockHashes"];

export async function taskHistory(root: string, window: VerifyWindow, record: TaskRecord): Promise<TaskHistory> {
  const versions = await recordVersions(root, record.id, window.head);
  const own = versions.filter((version) => sameIncarnation(version.record, record));
  const forkRecord = window.fork === null ? null : await recordAt(root, window.fork, record.id);
  const authority = authorityOf(window, forkRecord, own);
  const finish = own.find((version) => version.record.status === DONE) ?? null;
  const started = own.find((version) => version.record.base !== null) ?? finish;
  const done = record.status === DONE;
  const commits =
    done && finish !== null && started !== null ? { finished: finish.commit, started: started.commit } : null;
  const settled = done ? settledRecord(window, forkRecord, record, finish) : null;
  const source = done && settled !== null ? settled.record : record;
  const amendments = amendmentsOf(authority, source);
  const frozen = frozenValues(record, authority, amendments);
  const written = authority !== null && (authority.commit !== window.fork || amendments.some(movesBase));
  const base = await provenBase({
    amended: frozen.amended,
    head: window.head,
    range: baseRange(window),
    recorded: frozen.base,
    root,
    started,
    written,
  });
  return { authority, base, commits, finish, forkRecord, frozen, settled, started, versions };
}

function baseRange(window: VerifyWindow): BaseRange | null {
  const { commits, fork, ranged, target } = window;
  return !ranged || fork === null ? null : { commits, fork, target: target ?? fork };
}

function movesBase(amendment: AmendedValues): boolean {
  return amendment.base !== null;
}

export async function continuityProblems(
  context: VerifyContext,
  history: TaskHistory,
  record: TaskRecord,
  contractText: string,
): Promise<string[]> {
  const authority = history.authority === null ? [] : await authorityProblems(context, history, record);
  return [...authority, ...contractProblems(history, record, contractText), ...settledProblems(history, record)];
}

export function isNotesOnly(
  window: VerifyWindow,
  history: TaskHistory,
  record: TaskRecord,
  contractText: string,
): boolean {
  const { authority, forkRecord, frozen } = history;
  if (window.mode === "all" || forkRecord === null || authority?.commit !== window.fork) return false;
  if (forkRecord.status !== DONE || record.status !== DONE || hashContract(contractText) !== frozen.contractHash) {
    return false;
  }
  return changedFields(record, forkRecord).length === 0;
}

function authorityOf(
  window: VerifyWindow,
  forkRecord: TaskRecord | null,
  own: readonly RecordVersion[],
): Authority | null {
  if (window.fork !== null && forkRecord !== null && isOccupying(forkRecord.status)) {
    return { commit: window.fork, record: forkRecord };
  }
  const started = own.find((version) => inRange(window, version.commit) && version.record.base !== null);
  return started === undefined ? null : { commit: started.commit, record: started.record };
}

function settledRecord(
  window: VerifyWindow,
  forkRecord: TaskRecord | null,
  record: TaskRecord,
  finish: RecordVersion | null,
): Authority | null {
  if (window.fork !== null && forkRecord?.status === DONE && sameIncarnation(forkRecord, record)) {
    return { commit: finish?.commit ?? window.fork, record: forkRecord };
  }
  return finish;
}

function amendmentsOf(authority: Authority | null, source: TaskRecord): AmendedValues[] {
  if (authority === null) return [];
  return source.history.slice(authority.record.history.length).flatMap((event) => amendedValues(event) ?? []);
}

function frozenValues(record: TaskRecord, authority: Authority | null, amendments: readonly AmendedValues[]): Frozen {
  const reference = authority?.record ?? record;
  const newest = amendments.at(-1);
  const moved = amendments.findLast((amendment) => amendment.base !== null)?.base?.to;
  const gates = amendments.flatMap(({ gatesHash }) => (gatesHash === undefined ? [] : [{ gatesHash }])).at(-1);
  return {
    acceptedContracts: amendments.map((amendment) => amendment.contractHash),
    amended: newest !== undefined,
    base: moved ?? reference.base,
    contractHash: newest?.contractHash ?? reference.contractHash,
    gatesHash: gates === undefined ? reference.gatesHash : gates.gatesHash,
    lockHashes: newest === undefined ? reference.lockHashes : record.lockHashes,
    locksDigest: newest?.locksDigest ?? frozenDigest(reference.lockHashes),
  };
}

async function authorityProblems(context: VerifyContext, history: TaskHistory, record: TaskRecord): Promise<string[]> {
  const { authority, frozen } = history;
  if (authority === null) return [];
  const at = shortCommit(authority.commit);
  const rewritten = startsWith(record.history, authority.record.history)
    ? []
    : [`the record rewrote history that ${at} already held`];
  const fields = FROZEN_FIELDS.filter((field) => frozenFieldChanged(field, record, frozen)).map((field) =>
    frozen.amended
      ? `the record's ${field} differs from its newest accepted change`
      : `the record changed ${field} after ${at} without an accepted change`,
  );
  const contract = await authorityContractProblems(context, authority, frozen.acceptedContracts);
  return [...rewritten, ...fields, ...contract];
}

async function authorityContractProblems(
  context: VerifyContext,
  authority: Authority,
  accepted: readonly string[],
): Promise<string[]> {
  const frozen = authority.record.contractHash;
  if (frozen === null) return [];
  const stored = await contractAt(context.root, authority.commit, authority.record.id, context.config);
  if (stored !== null && [frozen, ...accepted].includes(hashContract(stored.text))) return [];
  return [`the contract at ${shortCommit(authority.commit)} does not match the hash that its record froze`];
}

function frozenFieldChanged(field: FrozenField, record: TaskRecord, frozen: Frozen): boolean {
  switch (field) {
    case "base":
      return record.base !== frozen.base;
    case "contractHash":
      return record.contractHash !== frozen.contractHash;
    case "gatesHash":
      return record.gatesHash !== frozen.gatesHash;
    case "lockHashes":
      return frozenDigest(record.lockHashes) !== frozen.locksDigest;
  }
}

function contractProblems(history: TaskHistory, record: TaskRecord, contractText: string): string[] {
  const done = record.status === DONE;
  if (!done && history.authority === null) return [];
  const frozen = history.frozen.contractHash;
  if (frozen === null) return done ? [NO_FROZEN_CONTRACT] : [];
  if (hashContract(contractText) === frozen) return [];
  if (done) return [CONTRACT_CHANGED];
  return [
    `the contract changed after the start and no accepted change froze it; a person accepts it with '${acceptCommand(record.id)}'`,
  ];
}

function settledProblems(history: TaskHistory, record: TaskRecord): string[] {
  const { settled } = history;
  if (record.status !== DONE || settled === null) return [];
  const changed = changedFields(record, settled.record);
  if (changed.length === 0) return [];
  return [
    `the record changed after the task finished in ${shortCommit(settled.commit)}: ${changed.join(", ")}; a done record changes only in notes, journalStats and knowledgeUsed`,
  ];
}

function changedFields(record: TaskRecord, reference: TaskRecord): string[] {
  const now: Record<string, unknown> = record;
  const then: Record<string, unknown> = reference;
  return [...new Set([...Object.keys(now), ...Object.keys(then)])]
    .filter((field) => !MUTABLE_FIELDS.has(field))
    .sort(compareStrings)
    .filter((field) => stableStringify(now[field]) !== stableStringify(then[field]));
}

function startsWith(history: TaskRecord["history"], prefix: TaskRecord["history"]): boolean {
  return prefix.every((event, index) => stableStringify(event) === stableStringify(history[index]));
}

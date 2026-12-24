import { doneChangeFields } from "../../domain/contract";
import { stableLine } from "../../domain/json";
import { type AmendedValues, amendedValues } from "../../domain/record";
import type { Contract, TaskRecord } from "../../domain/types";
import type { TaskHistory } from "./authority";
import type { VerifyContext } from "./context";
import { shortCommit } from "./record-history";
import { storedContract } from "./stage-contract";

export type FinishedChange = { at: string; values: AmendedValues };
export type FinishedChanges = { changes: FinishedChange[]; held: number };
export type PreFinish = { contractHash: string | null; gatesHash: string | null; locksDigest: string };

export const ACCEPTED_AFTER_FINISH: ReadonlySet<string> = new Set(["history", "contractHash", "signatures"]);
export const NO_FINISHED_CHANGES: FinishedChanges = { changes: [], held: 0 };

const AMENDED = "amended";
const DONE_EVENT = "done";
const NOT_FOUND = -1;
const DONE_LIMIT = "a done task's accepted change alters only its checks, invariants and criteria";

export function finishIndex(record: TaskRecord): number {
  return record.history.findLastIndex((event) => event.type === DONE_EVENT);
}

export function changesAfterFinish(settled: TaskRecord, record: TaskRecord): FinishedChanges {
  const held = settled.history;
  const finished = finishIndex(settled);
  if (finished === NOT_FOUND || record.history.length < held.length) return NO_FINISHED_CHANGES;
  if (!held.every((event, index) => stableLine(event) === stableLine(record.history[index]))) {
    return NO_FINISHED_CHANGES;
  }
  const changes: FinishedChange[] = [];
  for (const event of record.history.slice(finished + 1)) {
    const values = event.type === AMENDED ? amendedValues(event) : null;
    if (values === null) return NO_FINISHED_CHANGES;
    changes.push({ at: event.at, values });
  }
  return { changes, held: held.length - finished - 1 };
}

export function keepsSignatures(settled: TaskRecord, record: TaskRecord): boolean {
  const kept = new Set((record.signatures ?? []).map((entry) => stableLine(entry)));
  return (settled.signatures ?? []).every((entry) => kept.has(stableLine(entry)));
}

export function finishedChangeProblems(preFinish: PreFinish, changes: readonly FinishedChange[]): string[] {
  return changes.flatMap(({ at, values }) => {
    const moved = [
      ...(values.base === null ? [] : ["moves the base"]),
      ...(values.gatesHash === preFinish.gatesHash ? [] : ["names another gates hash"]),
      ...(values.locksDigest === preFinish.locksDigest ? [] : ["names other lock hashes"]),
    ];
    if (moved.length === 0) return [];
    return [`the change accepted at ${at}, after the task finished, ${moved.join(", ")}; ${DONE_LIMIT}`];
  });
}

export async function finishedContractProblems(
  context: VerifyContext,
  history: TaskHistory,
  contract: Contract,
): Promise<string[]> {
  const { finished, preFinish, settled } = history;
  const first = finished[0];
  if (first === undefined || settled === null) return [];
  const hash = preFinish.contractHash;
  if (hash === null) {
    return [
      `the task finished in ${shortCommit(settled.commit)} with no frozen contract hash, so the change accepted at ${first.at} cannot be compared with it`,
    ];
  }
  const found = await storedContract(context, contract.id, context.window.head, (candidate) => candidate === hash);
  if (found === null) {
    return [
      `git holds no contract that the task finished under in ${shortCommit(settled.commit)}, so the change accepted at ${first.at} cannot be compared with it`,
    ];
  }
  const changed = doneChangeFields(found.contract, contract);
  if (changed.length === 0) return [];
  return [
    `the change accepted at ${first.at}, after the task finished, also changes ${changed.join(", ")} of its contract; ${DONE_LIMIT}`,
  ];
}

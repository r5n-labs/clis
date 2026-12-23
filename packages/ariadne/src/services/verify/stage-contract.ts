import { hashContract } from "../../domain/contract";
import { amendedValues } from "../../domain/record";
import type { Contract, TaskRecord } from "../../domain/types";
import { runGit } from "../repo";
import { contractFile } from "../store";
import type { TaskHistory } from "./authority";
import type { VerifyContext } from "./context";
import { contractAt, sameIncarnation } from "./record-history";

export type StageContract =
  | { kind: "unchanged" }
  | { kind: "missing"; accepted: string }
  | { kind: "found"; accepted: string; contract: Contract; commit: string };

type AcceptedChange = { at: string; contractHash: string };

const UNCHANGED: StageContract = { kind: "unchanged" };
const STARTED = "started";
const AMENDED = "amended";
const LINE_BREAK = "\n";

export async function contractWhenPassed(
  context: VerifyContext,
  history: TaskHistory,
  record: TaskRecord,
  passedAt: string,
): Promise<StageContract> {
  const passed = Date.parse(passedAt);
  const changes = acceptedChanges(record);
  const later = changes.filter((change) => Date.parse(change.at) > passed);
  const [first] = later;
  if (first === undefined) return UNCHANGED;
  const earlier = changes.filter((change) => Date.parse(change.at) <= passed).at(-1);
  const before = earlier?.contractHash ?? startHash(history, record);
  const current = history.frozen.contractHash;
  if (before === current) return UNCHANGED;
  const skipped = new Set([current, ...later.map((change) => change.contractHash)]);
  const tip = before === null ? (holderOf(history, record, first) ?? context.window.head) : context.window.head;
  const accepts = (hash: string): boolean => (before === null ? !skipped.has(hash) : hash === before);
  const found = await storedContract(context, record.id, tip, accepts);
  return found === null ? { accepted: first.at, kind: "missing" } : { ...found, accepted: first.at, kind: "found" };
}

function acceptedChanges(record: TaskRecord): AcceptedChange[] {
  const start = record.history.findLastIndex((event) => event.type === STARTED);
  return record.history.slice(start + 1).flatMap((event) => {
    const values = amendedValues(event);
    return values === null ? [] : [{ at: event.at, contractHash: values.contractHash }];
  });
}

function startHash(history: TaskHistory, record: TaskRecord): string | null {
  const started = history.versions.find(
    (version) =>
      sameIncarnation(version.record, record) &&
      version.record.base !== null &&
      acceptedChanges(version.record).length === 0,
  );
  return started?.record.contractHash ?? null;
}

function holderOf(history: TaskHistory, record: TaskRecord, change: AcceptedChange): string | null {
  const holder = history.versions.find(
    (version) =>
      sameIncarnation(version.record, record) &&
      version.record.history.some((event) => event.type === AMENDED && event.at === change.at),
  );
  return holder?.commit ?? null;
}

export async function storedContract(
  context: VerifyContext,
  id: string,
  tip: string,
  accepts: (hash: string) => boolean,
): Promise<{ contract: Contract; commit: string } | null> {
  const args = ["log", "--full-history", "--topo-order", "--format=%H", tip, "--", contractFile(id)];
  const log = await runGit(context.root, args);
  for (const commit of log.stdout.split(LINE_BREAK).filter((line) => line.length > 0)) {
    const stored = await contractAt(context.root, commit, id, context.config);
    const contract = stored?.contract ?? null;
    if (stored !== null && contract !== null && accepts(hashContract(stored.text))) return { commit, contract };
  }
  return null;
}

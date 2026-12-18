import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { Exit, errorCode, errorMessage, writeFileAtomically } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import {
  childPath,
  readEnum,
  readList,
  readMap,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readPositiveInteger,
  ValidationError,
} from "../../domain/validate";
import type { Clock } from "../clock";
import { isInterrupted } from "../interrupts";
import { compareTimestampIds } from "../ledger-files";
import { PRIVATE_FILE_MODE } from "../run-ledger/turns";
import { type PersonAction, readAction } from "../run-queue/lease-schema";
import { notifyLogPath, notifyOutboxPath, type RunPaths, reportPath } from "../run-queue/paths";
import { parseReportText, reportRuns } from "../run-queue/report";
import { type ReportTask, type RunQueueReport, TASK_OUTCOMES, type TaskOutcome } from "../run-queue/report-schema";
import { announced, type NotifyEvent, type NotifyTask, readNotifyEvent, taskEvent } from "./events";
import type { NotifyFailure } from "./send";

export type DeliveredKey = {
  outcome: TaskOutcome;
  stage?: string | null;
  reason?: string | null;
  action?: PersonAction | null;
};
export type OutboxEntry = { event: NotifyEvent; attempts: number; lastAttempt: string | null; lastRun: string | null };
export type Outbox = {
  version: typeof NOTIFY_OUTBOX_VERSION;
  delivered: Map<string, DeliveredKey>;
  pending: OutboxEntry[];
};
export type OpenedOutbox = { outbox: Outbox; warning: string | null };
export type SendNotification = (event: NotifyEvent, heading: string) => Promise<NotifyFailure | null>;
export type SaveOutbox = () => boolean;
export type Flushed = { delivered: number; failure: NotifyFailure | null };

type FileRead = { kind: "read"; outbox: Outbox } | { kind: "missing" } | { kind: "unreadable"; cause: string };
type LastEvent = "same" | "seeded" | "differs";

export const NOTIFY_OUTBOX_VERSION = 1;
export const NOTIFY_RETRY_BASE_MS = 30_000;
export const NOTIFY_RETRY_CAP_MS = 3_600_000;

const RETRY_GROWTH = 2;
const FIRST_RETRY = 1;
const NOT_FOUND = "ENOENT";
const UNAVAILABLE: TaskOutcome = "unavailable";
const SKIPPED: TaskOutcome = "skipped";
const OUTBOX_SUBJECT = "notify.json";
const ENDED = "ended";
const OUTBOX_KEYS = ["version", "delivered", "pending"];
const ENTRY_KEYS = ["event", "attempts", "lastAttempt", "lastRun"];
const KEY_KEYS = ["outcome", "stage", "reason", "action"];

export function emptyOutbox(): Outbox {
  return { delivered: new Map(), pending: [], version: NOTIFY_OUTBOX_VERSION };
}

export function readOutbox(paths: RunPaths, run: string): OpenedOutbox {
  const path = notifyOutboxPath(paths);
  const read = readOutboxFile(path);
  if (read.kind === "read") return { outbox: read.outbox, warning: null };
  const warning =
    read.kind === "missing"
      ? null
      : `${path} cannot be read (${read.cause}); ari starts a new queue of notifications from the newest report that sent any`;
  return { outbox: seededOutbox(paths, run), warning };
}

export function readQueuedOutbox(paths: RunPaths): Outbox | null {
  const read = readOutboxFile(notifyOutboxPath(paths));
  return read.kind === "read" ? read.outbox : null;
}

export function writeOutbox(paths: RunPaths, outbox: Outbox): string | null {
  const cause = storeOutbox(paths, outbox);
  return cause === null
    ? null
    : `${notifyOutboxPath(paths)} cannot be written (${cause}); ari keeps this run's notifications in memory`;
}

export function storeOutbox(paths: RunPaths, outbox: Outbox): string | null {
  try {
    mkdirSync(paths.run, { recursive: true });
    writeFileAtomically(notifyOutboxPath(paths), serialised(outbox), { mode: PRIVATE_FILE_MODE });
    return null;
  } catch (error) {
    if (errorCode(error) === undefined) throw error;
    return errorMessage(error);
  }
}

export function seededOutbox(paths: RunPaths, run: string): Outbox {
  const outbox = emptyOutbox();
  const sent = reportRuns(paths.reports)
    .filter((id) => compareTimestampIds(id, run) < 0)
    .findLast((id) => existsSync(notifyLogPath(paths, id)));
  const report = sent === undefined ? null : readableReport(paths, sent);
  for (const task of report?.tasks ?? []) {
    if (announced(task.outcome) && task.outcome !== SKIPPED) outbox.delivered.set(task.id, seededKey(task));
  }
  return outbox;
}

export function entryKey(entry: NotifyTask): DeliveredKey {
  const { action, outcome, reason, stage } = entry;
  return outcome === UNAVAILABLE ? { outcome, stage } : { action, outcome, reason, stage };
}

export function queueTask(outbox: Outbox, report: RunQueueReport, entry: ReportTask, fresh: boolean): boolean {
  const key = entryKey(entry);
  const last = fresh ? "differs" : lastEvent(outbox, entry.id, key);
  if (last === "same") return false;
  if (last === "seeded") {
    outbox.delivered.set(entry.id, key);
    return true;
  }
  removePending(outbox, (pending) => pending.event.task?.id === entry.id);
  outbox.pending.push(freshEntry(taskEvent(report, entry)));
  return true;
}

export function forgetStarted(outbox: Outbox, id: string): boolean {
  const last = queuedTask(outbox, id)?.outcome ?? outbox.delivered.get(id)?.outcome;
  if (last === undefined || last === UNAVAILABLE) return false;
  outbox.delivered.delete(id);
  return true;
}

export function queueRun(outbox: Outbox, event: NotifyEvent, finished: (id: string) => boolean): OutboxEntry[] {
  const replaced = removePending(outbox, (pending) => pending.event.kind === "run");
  outbox.pending.push(freshEntry(event));
  for (const id of [...outbox.delivered.keys()]) {
    if (finished(id)) outbox.delivered.delete(id);
  }
  return replaced;
}

export function withdrawRun(outbox: Outbox, run: string, replaced: readonly OutboxEntry[]): boolean {
  const withdrawn = removePending(outbox, (pending) => pending.event.kind === "run" && pending.event.run === run);
  if (withdrawn.length === 0) return false;
  outbox.pending.push(...replaced);
  return true;
}

export function retryDelay(attempts: number): number {
  return Math.min(NOTIFY_RETRY_BASE_MS * RETRY_GROWTH ** (attempts - FIRST_RETRY), NOTIFY_RETRY_CAP_MS);
}

export function dueEvents(outbox: Outbox, now: number, run: string | null): OutboxEntry[] {
  return outbox.pending.filter((entry) => {
    if (entry.attempts === 0 || entry.lastAttempt === null) return true;
    if (run !== null && entry.lastRun !== run) return true;
    return now - Date.parse(entry.lastAttempt) >= retryDelay(entry.attempts);
  });
}

export function notificationsDue(paths: RunPaths, now: number): boolean {
  const outbox = readQueuedOutbox(paths);
  return outbox !== null && dueEvents(outbox, now, null).length > 0;
}

export async function flushOutbox(
  outbox: Outbox,
  send: SendNotification,
  clock: Clock,
  run: string | null,
  save: SaveOutbox,
): Promise<Flushed> {
  let delivered = 0;
  for (const entry of dueEvents(outbox, Date.parse(clock()), run)) {
    if (isInterrupted()) break;
    const failure = await send(entry.event, heading(entry, clock()));
    if (failure !== null) {
      retryLater(outbox, entry, clock(), run);
      save();
      return { delivered, failure };
    }
    delivered += 1;
    removePending(outbox, (pending) => pending === entry);
    if (entry.event.task !== null) outbox.delivered.set(entry.event.task.id, entryKey(entry.event.task));
    if (!save()) break;
  }
  return { delivered, failure: null };
}

function heading(entry: OutboxEntry, at: string): string {
  const { summary, task } = entry.event;
  const subject = task === null ? `run ${summary?.state ?? ENDED}` : `task ${task.id} ${task.outcome}`;
  const attempt = entry.attempts === 0 ? "" : ` (attempt ${entry.attempts + 1})`;
  return `[ari] ${at} ${subject}${attempt}`;
}

function retryLater(outbox: Outbox, entry: OutboxEntry, at: string, run: string | null): void {
  entry.attempts += 1;
  entry.lastAttempt = at;
  entry.lastRun = run;
  const index = outbox.pending.indexOf(entry);
  if (index === -1) return;
  outbox.pending.splice(index, 1);
  outbox.pending.push(entry);
}

function lastEvent(outbox: Outbox, id: string, key: DeliveredKey): LastEvent {
  const queued = queuedTask(outbox, id);
  if (queued !== null) return sameKey(entryKey(queued), key) ? "same" : "differs";
  const delivered = outbox.delivered.get(id);
  if (delivered === undefined) return "differs";
  if (Object.hasOwn(delivered, "stage")) return sameKey(delivered, key) ? "same" : "differs";
  return sameKey(delivered, stageless(key)) ? "seeded" : "differs";
}

function queuedTask(outbox: Outbox, id: string): NotifyTask | null {
  return outbox.pending.find((entry) => entry.event.task?.id === id)?.event.task ?? null;
}

function removePending(outbox: Outbox, matches: (entry: OutboxEntry) => boolean): OutboxEntry[] {
  const removed = outbox.pending.filter(matches);
  for (const entry of removed) outbox.pending.splice(outbox.pending.indexOf(entry), 1);
  return removed;
}

function freshEntry(event: NotifyEvent): OutboxEntry {
  return { attempts: 0, event, lastAttempt: null, lastRun: null };
}

function sameKey(left: DeliveredKey, right: DeliveredKey): boolean {
  return stableStringify(left) === stableStringify(right);
}

function stageless(key: DeliveredKey): DeliveredKey {
  const { action = null, outcome, reason = null } = key;
  return outcome === UNAVAILABLE ? { outcome } : { action, outcome, reason };
}

function seededKey(task: ReportTask): DeliveredKey {
  const key = entryKey(task);
  return task.stage === null && task.worktree !== null ? stageless(key) : key;
}

function readableReport(paths: RunPaths, run: string): RunQueueReport | null {
  const path = reportPath(paths, run);
  try {
    return parseReportText(readFileSync(path, "utf8"), path);
  } catch (error) {
    if (errorCode(error) !== undefined || error instanceof SyntaxError || error instanceof Exit) return null;
    throw error;
  }
}

function readOutboxFile(path: string): FileRead {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return { kind: "missing" };
    if (errorCode(error) === undefined) throw error;
    return { cause: errorMessage(error), kind: "unreadable" };
  }
  try {
    return { kind: "read", outbox: parseOutbox(JSON.parse(text)) };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ValidationError) {
      return { cause: error.message, kind: "unreadable" };
    }
    throw error;
  }
}

function parseOutbox(value: unknown): Outbox {
  const raw = readObject(value, OUTBOX_SUBJECT, OUTBOX_KEYS);
  const version = readPositiveInteger(raw.version, childPath(OUTBOX_SUBJECT, "version"));
  if (version !== NOTIFY_OUTBOX_VERSION) throw new ValidationError(`version ${version} is not supported`);
  return {
    delivered: new Map(readMap(raw.delivered, childPath(OUTBOX_SUBJECT, "delivered"), readKey)),
    pending: readList(raw.pending, childPath(OUTBOX_SUBJECT, "pending"), readEntry),
    version: NOTIFY_OUTBOX_VERSION,
  };
}

function readKey(value: unknown, path: string): DeliveredKey {
  const raw = readObject(value, path, KEY_KEYS);
  const at = (key: string): string => childPath(path, key);
  return {
    outcome: readEnum(TASK_OUTCOMES, raw.outcome, at("outcome")),
    ...(raw.stage === undefined ? {} : { stage: readNullableString(raw.stage, at("stage")) }),
    ...(raw.reason === undefined ? {} : { reason: readNullableString(raw.reason, at("reason")) }),
    ...(raw.action === undefined ? {} : { action: readNullableAction(raw.action, at("action")) }),
  };
}

function readNullableAction(value: unknown, path: string): PersonAction | null {
  return value === null ? null : readAction(value, path);
}

function readEntry(value: unknown, path: string): OutboxEntry {
  const raw = readObject(value, path, ENTRY_KEYS);
  const at = (key: string): string => childPath(path, key);
  const lastAttempt = readNullableString(raw.lastAttempt, at("lastAttempt"));
  if (lastAttempt !== null && Number.isNaN(Date.parse(lastAttempt))) {
    throw new ValidationError(`${at("lastAttempt")} must be a time or null`);
  }
  return {
    attempts: readNonNegativeInteger(raw.attempts, at("attempts")),
    event: readNotifyEvent(raw.event, at("event")),
    lastAttempt,
    lastRun: readNullableString(raw.lastRun, at("lastRun")),
  };
}

function serialised(outbox: Outbox): string {
  return stableStringify({
    delivered: Object.fromEntries(outbox.delivered),
    pending: outbox.pending,
    version: outbox.version,
  });
}

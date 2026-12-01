import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import type { JournalEvent } from "../domain/types";
import { ValidationError } from "../domain/validate";
import { parseJournalEvent } from "./record-schema";
import { requireTaskId } from "./store";

const JOURNAL_DIRECTORY = "journal";
const JOURNAL_EXTENSION = ".jsonl";
const CHUNK_BYTES = 65_536;
const BATCH_EVENTS = 1000;
const LINE_FEED = 10;

export function journalTail(state: string, id: string, count: number): JournalEvent[] {
  const events: JournalEvent[] = [];
  if (count === 0) return events;
  for (const line of linesFromEnd(journalPath(state, id))) {
    const event = eventOf(line, id);
    if (event !== null) events.push(event);
    if (events.length === count) break;
  }
  return events.reverse();
}

export function* journalBatches(state: string, id: string): Generator<JournalEvent[]> {
  let batch: JournalEvent[] = [];
  for (const line of linesFromStart(journalPath(state, id))) {
    const event = eventOf(line, id);
    if (event === null) continue;
    batch.push(event);
    if (batch.length < BATCH_EVENTS) continue;
    yield batch;
    batch = [];
  }
  if (batch.length > 0) yield batch;
}

function journalPath(state: string, id: string): string {
  return join(state, JOURNAL_DIRECTORY, `${requireTaskId(id)}${JOURNAL_EXTENSION}`);
}

function eventOf(line: Buffer, id: string): JournalEvent | null {
  try {
    const event = parseJournalEvent(JSON.parse(line.toString("utf8")));
    return event.task === id ? event : null;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ValidationError) return null;
    throw error;
  }
}

function* linesFromStart(path: string): Generator<Buffer> {
  let pending: Buffer[] = [];
  for (const chunk of chunksOf(path, false)) {
    let from = 0;
    for (let end = chunk.indexOf(LINE_FEED); end !== -1; end = chunk.indexOf(LINE_FEED, from)) {
      yield Buffer.concat([...pending, chunk.subarray(from, end)]);
      pending = [];
      from = end + 1;
    }
    pending.push(chunk.subarray(from));
  }
  yield Buffer.concat(pending);
}

function* linesFromEnd(path: string): Generator<Buffer> {
  let pending: Buffer[] = [];
  for (const chunk of chunksOf(path, true)) {
    let until = chunk.length;
    for (
      let end = chunk.lastIndexOf(LINE_FEED);
      end !== -1;
      end = end === 0 ? -1 : chunk.lastIndexOf(LINE_FEED, end - 1)
    ) {
      yield Buffer.concat([chunk.subarray(end + 1, until), ...pending]);
      pending = [];
      until = end;
    }
    pending.unshift(chunk.subarray(0, until));
  }
  yield Buffer.concat(pending);
}

function* chunksOf(path: string, backwards: boolean): Generator<Buffer> {
  if (!existsSync(path)) return;
  const file = openSync(path, "r");
  try {
    const { size } = fstatSync(file);
    for (let read = 0; read < size; read += CHUNK_BYTES) {
      const length = Math.min(CHUNK_BYTES, size - read);
      const chunk = Buffer.alloc(length);
      const bytes = readSync(file, chunk, 0, length, backwards ? size - read - length : read);
      yield chunk.subarray(0, bytes);
    }
  } finally {
    closeSync(file);
  }
}

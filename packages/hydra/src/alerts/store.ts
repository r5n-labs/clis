import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hasErrorCode, writeFileAtomically } from "@r5n/cli-core";
import { array, boolean, enums, fail, number, object, optional, record, string } from "banditypes";
import { SINK_NAMES, type SinkName } from "../config/alerts";
import { wholeNumber } from "../schema";
import type { ReasonEntry, SinkWindow } from "./limiter";
import type { DigestItem } from "./text";
import { isAlertReason } from "./types";

export const ALERTS_SUBDIR = "alerts";

export type QueuedMessage = {
  attempts: number;
  createdAt: number;
  error?: string;
  held?: boolean;
  id: string;
  items: DigestItem[];
  kind: "alert" | "digest";
  nextAttemptAt: number;
  sink: SinkName;
  text: string;
};

export type SinkStop = { at: number; detail: string; signature: string; status: number };

export type QueueState = {
  messages: QueuedMessage[];
  reasons: Record<string, ReasonEntry>;
  stopped: Partial<Record<SinkName, SinkStop>>;
  version: typeof QUEUE_VERSION;
  windows: Partial<Record<SinkName, SinkWindow>>;
};

export type AlertStore = { load(): QueueState; save(state: QueueState): void };

const QUEUE_VERSION = 2;
const POOL_ERA_QUEUE_VERSION = 1;
const QUEUE_FILE = "queue.json";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;

const maybeString = () => string().or(optional());
const count = wholeNumber(0);
const reason = string().map((value) => (isAlertReason(value) ? value : fail()));
const sink = enums(SINK_NAMES);
const itemSchema = object({ count, profile: maybeString(), reason });
const alertSchema = object({ detail: maybeString(), profile: maybeString(), reason, runner: maybeString() });
const messageSchema = object({
  attempts: count,
  createdAt: number(),
  error: maybeString(),
  held: boolean().or(optional()),
  id: string(),
  items: array(itemSchema),
  kind: enums(["alert", "digest"] as const),
  nextAttemptAt: number(),
  sink,
  text: string(),
});
const reasonSchema = object({
  alert: alertSchema,
  firstRepeatAt: number().or(optional()),
  repeats: count,
  sentAt: number(),
});
const stopSchema = object({ at: number(), detail: string(), signature: string(), status: number() });
const windowSchema = object({ sent: count, start: number() });
const stateSchema = object({
  messages: array(messageSchema),
  reasons: record(reasonSchema),
  stopped: object({ command: stopSchema.or(optional()), discord: stopSchema.or(optional()) }),
  version: enums([QUEUE_VERSION] as const),
  windows: object({ command: windowSchema.or(optional()), discord: windowSchema.or(optional()) }),
});

function isPoolEraQueue(value: unknown): boolean {
  return typeof value === "object" && value !== null && "version" in value && value.version === POOL_ERA_QUEUE_VERSION;
}

export function emptyQueueState(): QueueState {
  return { messages: [], reasons: {}, stopped: {}, version: QUEUE_VERSION, windows: {} };
}

export function alertQueuePath(home: string): string {
  return join(home, ALERTS_SUBDIR, QUEUE_FILE);
}

export function memoryAlertStore(initial: QueueState = emptyQueueState()): AlertStore {
  let saved = structuredClone(initial);
  return {
    load: () => structuredClone(saved),
    save(state) {
      saved = structuredClone(state);
    },
  };
}

export function fileAlertStore(home: string): AlertStore {
  const path = alertQueuePath(home);
  return {
    load() {
      let content: string;
      try {
        content = readFileSync(path, "utf-8");
      } catch (error) {
        if (hasErrorCode(error, "ENOENT")) return emptyQueueState();
        throw new Error(`Cannot read the alert queue ${path}`, { cause: error });
      }
      try {
        const parsed: unknown = JSON.parse(content);
        if (isPoolEraQueue(parsed)) return emptyQueueState();
        return stateSchema(parsed) as QueueState;
      } catch (error) {
        throw new Error(`The alert queue ${path} is damaged; move it aside to start an empty queue`, { cause: error });
      }
    },
    save(state) {
      mkdirSync(join(home, ALERTS_SUBDIR), { mode: PRIVATE_DIR, recursive: true });
      writeFileAtomically(path, `${JSON.stringify(state)}\n`, { mode: PRIVATE_FILE });
    },
  };
}

import { randomUUID } from "node:crypto";
import type { SinkName } from "../config/alerts";
import { type Admitted, admit, dueRepeats, windowEnded, windowFull } from "./limiter";
import type { AlertStore, QueuedMessage, QueueState } from "./store";
import { type DigestItem, isoTime, mergeItems, renderAlert, renderDigest } from "./text";
import { type Alert, type AlertSink, type Clock, type Delivery, SYSTEM_CLOCK } from "./types";

export const UNDELIVERED_AFTER_MS = 60 * 60_000;
export const MAX_QUEUED_PER_SINK = 100;

export type DeliveryEvent = { delivery: Delivery; kind: QueuedMessage["kind"]; sink: SinkName };

export type AlertQueueOptions = {
  clock?: Clock;
  host?: string;
  onDelivery?(event: DeliveryEvent): void;
  sinks: readonly AlertSink[];
  store: AlertStore;
};

export type AlertQueue = {
  deliver(options?: { flush?: boolean }): Promise<void>;
  raise(alert: Alert): void;
  snapshot(): QueueState;
};

export type Undelivered = { count: number; error?: string; oldest: number; sink: SinkName };

const BASE_RETRY_MS = 30_000;
const MAX_RETRY_MS = 30 * 60_000;

export function retryDelay(attempts: number): number {
  return Math.min(BASE_RETRY_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_MS);
}

export function undeliveredAlerts(state: QueueState, now: number, sinks: readonly SinkName[]): Undelivered[] {
  const waiting = new Map<SinkName, Undelivered>();
  for (const message of state.messages) {
    if (!sinks.includes(message.sink)) continue;
    const entry = waiting.get(message.sink);
    if (!entry) {
      waiting.set(message.sink, { count: 1, error: message.error, oldest: message.createdAt, sink: message.sink });
      continue;
    }
    entry.count++;
    entry.error = message.error ?? entry.error;
    entry.oldest = Math.min(entry.oldest, message.createdAt);
  }
  return [...waiting.values()].filter((entry) => now - entry.oldest >= UNDELIVERED_AFTER_MS);
}

export function createAlertQueue(options: AlertQueueOptions): AlertQueue {
  const clock = options.clock ?? SYSTEM_CLOCK;
  const state = options.store.load();
  const save = (): void => options.store.save(state);

  function forSink(sink: SinkName): QueuedMessage[] {
    return state.messages.filter((message) => message.sink === sink);
  }

  function fold(sink: SinkName, folded: readonly QueuedMessage[]): QueuedMessage | undefined {
    if (folded.length === 0) return undefined;
    const now = clock.now();
    const from = Math.min(...folded.map((message) => message.createdAt));
    const items: DigestItem[] = mergeItems(folded.flatMap((message) => message.items));
    const error = folded.findLast((message) => message.error !== undefined)?.error;
    const digest: QueuedMessage = {
      attempts: Math.max(...folded.map((message) => message.attempts)),
      createdAt: from,
      ...(error === undefined ? {} : { error }),
      id: randomUUID(),
      items,
      kind: "digest",
      nextAttemptAt: Math.max(now, ...folded.map((message) => message.nextAttemptAt)),
      sink,
      text: renderDigest(items, { at: now, host: options.host, from }),
    };
    const first = state.messages.indexOf(folded[0] as QueuedMessage);
    const rest = state.messages.filter((message) => !folded.includes(message));
    rest.splice(Math.min(first, rest.length), 0, digest);
    state.messages = rest;
    return digest;
  }

  function enqueue({ alert, count, since }: Admitted, exclude?: SinkName): void {
    const now = clock.now();
    const text = renderAlert(alert, { at: now, count, host: options.host, since });
    const item: DigestItem = alert.profile
      ? { count, profile: alert.profile, reason: alert.reason }
      : { count, reason: alert.reason };
    for (const sink of options.sinks) {
      if (sink.name === exclude) continue;
      const queued = forSink(sink.name);
      if (queued.length >= MAX_QUEUED_PER_SINK) fold(sink.name, queued);
      state.messages.push({
        attempts: 0,
        createdAt: now,
        id: randomUUID(),
        items: [item],
        kind: "alert",
        nextAttemptAt: now,
        sink: sink.name,
        text,
      });
    }
  }

  function raiseInternal(alert: Alert, exclude?: SinkName): void {
    const admitted = admit(state.reasons, alert, clock.now());
    if (admitted) enqueue(admitted, exclude);
  }

  function stopped(sink: AlertSink): boolean {
    const stop = state.stopped[sink.name];
    if (!stop) return false;
    if (stop.signature === sink.signature()) return true;
    delete state.stopped[sink.name];
    const now = clock.now();
    for (const message of forSink(sink.name)) message.nextAttemptAt = Math.min(message.nextAttemptAt, now);
    return false;
  }

  async function send(sink: AlertSink, message: QueuedMessage): Promise<boolean> {
    const delivery = await sink.send(message.text);
    const now = clock.now();
    options.onDelivery?.({ delivery, kind: message.kind, sink: sink.name });
    switch (delivery.outcome) {
      case "delivered": {
        state.messages = state.messages.filter((queued) => queued !== message);
        const window = state.windows[sink.name] ?? { sent: 0, start: now };
        state.windows[sink.name] = { ...window, sent: window.sent + 1 };
        save();
        return true;
      }
      case "failed":
        message.attempts++;
        message.error = delivery.detail;
        message.nextAttemptAt = now + Math.max(retryDelay(message.attempts), delivery.retryAfterMs ?? 0);
        save();
        return false;
      case "stopped":
        message.error = delivery.detail;
        state.stopped[sink.name] = {
          at: now,
          detail: delivery.detail,
          signature: sink.signature(),
          status: delivery.status,
        };
        raiseInternal(
          { detail: `${sink.describe}: ${delivery.detail} (HTTP ${delivery.status})`, reason: "sink-stopped" },
          sink.name,
        );
        save();
        return false;
    }
  }

  async function deliverTo(sink: AlertSink, flush: boolean): Promise<void> {
    if (stopped(sink)) return;
    const held = () => forSink(sink.name).filter((message) => message.held);
    if (windowEnded(state.windows[sink.name], clock.now())) {
      fold(sink.name, held());
      delete state.windows[sink.name];
    }

    const now = clock.now();
    const queued = forSink(sink.name);
    if (queued.some((message) => message.attempts > 0 && message.nextAttemptAt > now)) return;
    const due = queued.filter((message) => !message.held && message.nextAttemptAt <= now);
    for (const message of due) {
      if (windowFull(state.windows[sink.name])) {
        message.held = true;
        continue;
      }
      if (!(await send(sink, message))) return save();
    }
    save();

    const digest = flush ? fold(sink.name, held()) : undefined;
    if (digest) await send(sink, digest);
  }

  function raiseUndelivered(): void {
    const now = clock.now();
    const names = options.sinks.map((sink) => sink.name);
    for (const waiting of undeliveredAlerts(state, now, names)) {
      const alerts = waiting.count === 1 ? "1 alert" : `${waiting.count} alerts`;
      raiseInternal(
        {
          detail: `${alerts} for the ${waiting.sink} sink, the oldest from ${isoTime(waiting.oldest)}`,
          reason: "alert-undelivered",
        },
        waiting.sink,
      );
    }
  }

  async function deliverAll(flush: boolean): Promise<void> {
    for (const admitted of dueRepeats(state.reasons, clock.now())) enqueue(admitted);
    save();
    for (const sink of options.sinks) await deliverTo(sink, flush);
    raiseUndelivered();
    save();
  }

  let delivering: Promise<void> | undefined;

  return {
    deliver({ flush = false } = {}) {
      delivering ??= deliverAll(flush).finally(() => {
        delivering = undefined;
      });
      return delivering;
    },
    raise(alert) {
      raiseInternal(alert);
      save();
    },
    snapshot: () => structuredClone(state),
  };
}

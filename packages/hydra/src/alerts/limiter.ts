import type { Alert } from "./types";

export const REASON_WINDOW_MS = 15 * 60_000;
export const SINK_WINDOW_MS = 10 * 60_000;
export const SINK_WINDOW_LIMIT = 10;

export type ReasonEntry = { alert: Alert; firstRepeatAt?: number; repeats: number; sentAt: number };

export type SinkWindow = { sent: number; start: number };

export type Admitted = { alert: Alert; count: number; since?: number };

const KEY_SEPARATOR = "/";

export function reasonKey(alert: Alert): string {
  return [alert.profile ?? "", alert.reason].join(KEY_SEPARATOR);
}

export function admit(entries: Record<string, ReasonEntry>, alert: Alert, now: number): Admitted | undefined {
  const key = reasonKey(alert);
  const entry = entries[key];
  if (entry && now < entry.sentAt + REASON_WINDOW_MS) {
    entries[key] = { ...entry, alert, firstRepeatAt: entry.firstRepeatAt ?? now, repeats: entry.repeats + 1 };
    return undefined;
  }
  entries[key] = { alert, repeats: 0, sentAt: now };
  return entry && entry.repeats > 0
    ? { alert, count: entry.repeats + 1, since: entry.firstRepeatAt }
    : { alert, count: 1 };
}

export function dueRepeats(entries: Record<string, ReasonEntry>, now: number): Admitted[] {
  const due: Admitted[] = [];
  for (const [key, entry] of Object.entries(entries)) {
    if (now < entry.sentAt + REASON_WINDOW_MS) continue;
    if (entry.repeats === 0) {
      delete entries[key];
      continue;
    }
    due.push({ alert: entry.alert, count: entry.repeats, since: entry.firstRepeatAt });
    entries[key] = { alert: entry.alert, repeats: 0, sentAt: now };
  }
  return due;
}

export function windowEnded(window: SinkWindow | undefined, now: number): boolean {
  return window !== undefined && now >= window.start + SINK_WINDOW_MS;
}

export function windowFull(window: SinkWindow | undefined): boolean {
  return window !== undefined && window.sent >= SINK_WINDOW_LIMIT;
}

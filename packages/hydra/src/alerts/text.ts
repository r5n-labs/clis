import { ALERT_REASONS, type Alert, type AlertReason } from "./types";

export const MAX_TEXT_LENGTH = 1500;

export type DigestItem = { count: number; profile?: string; reason: AlertReason };

export type AlertContext = { at: number; count: number; host?: string; since?: number };

const MAX_NAME_LENGTH = 64;
const MAX_DETAIL_LENGTH = 300;
const NAME_UNSAFE = /[^A-Za-z0-9._-]/g;
const DETAIL_UNSAFE = /[\p{Cc}\p{Cf}`]+/gu;
const WHITESPACE = /\s+/g;
const ELLIPSIS = "…";
const MILLISECONDS = /\.\d{3}Z$/;
const KEY_SEPARATOR = "\u0000";
const FIELD_SEPARATOR = " · ";

export function renderAlert(alert: Alert, context: AlertContext): string {
  const where = [
    context.host ? `host ${safeName(context.host)}` : "",
    alert.profile ? `profile ${safeName(alert.profile)}` : "",
    alert.runner ? `runner ${safeName(alert.runner)}` : "",
  ].filter(Boolean);
  const lines = [
    `[hydra] ${alert.reason}: ${ALERT_REASONS[alert.reason]}`,
    where.join(FIELD_SEPARATOR),
    alert.detail ? `detail ${safeDetail(alert.detail)}` : "",
    context.count > 1 ? `count ${context.count}${context.since ? ` since ${isoTime(context.since)}` : ""}` : "",
    `time ${isoTime(context.at)}`,
  ];
  return clip(lines.filter(Boolean));
}

export function renderDigest(
  items: readonly DigestItem[],
  context: { at: number; host?: string; from: number },
): string {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const header = [
    `[hydra] digest: ${total} ${total === 1 ? "alert" : "alerts"} held back from ${isoTime(context.from)} to ${isoTime(context.at)}`,
    context.host ? `host ${safeName(context.host)}` : "",
  ].filter(Boolean);
  const body = mergeItems(items).map(
    (item) =>
      `${item.count} × ${item.reason}${item.profile ? `${FIELD_SEPARATOR}profile ${safeName(item.profile)}` : ""}`,
  );
  return clip([...header, ...body, `time ${isoTime(context.at)}`]);
}

export function mergeItems(items: readonly DigestItem[]): DigestItem[] {
  const merged = new Map<string, DigestItem>();
  for (const item of items) {
    const key = `${item.reason}${KEY_SEPARATOR}${item.profile ?? ""}`;
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, count: existing.count + item.count } : { ...item });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

export function isoTime(ms: number): string {
  return new Date(ms).toISOString().replace(MILLISECONDS, "Z");
}

export function safeDetail(text: string): string {
  return truncate(text.replace(DETAIL_UNSAFE, " ").replace(WHITESPACE, " ").trim(), MAX_DETAIL_LENGTH);
}

function safeName(name: string): string {
  return truncate(name.replace(NAME_UNSAFE, "_"), MAX_NAME_LENGTH);
}

function truncate(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length - 1)}${ELLIPSIS}`;
}

function clip(lines: string[]): string {
  const kept: string[] = [];
  let length = 0;
  for (const [index, line] of lines.entries()) {
    const rest = lines.length - index - 1;
    const more = `${ELLIPSIS} ${rest + 1} more ${rest === 0 ? "line" : "lines"}`;
    if (length + line.length + 1 + (rest > 0 ? more.length + 1 : 0) > MAX_TEXT_LENGTH) {
      kept.push(more);
      break;
    }
    kept.push(line);
    length += line.length + 1;
  }
  return kept.join("\n").slice(0, MAX_TEXT_LENGTH);
}

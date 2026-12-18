import { Exit } from "@r5n/cli-core";
import type { Clock } from "../clock";
import type { Delivery } from "../run-notify/deliver";
import { tasksWaitingForPeople } from "../run-queue/report";
import type { RunQueueReport } from "../run-queue/report-schema";
import { classifyPass, didWork, leftUnavailable, type PassVerdict } from "./classify";
import type { Pass } from "./pass";

export type WatchSettings = { intervalSeconds: number; problem: string | null };
export type WatchDeps = {
  clock: Clock;
  wait: (ms: number) => Promise<void>;
  settings: () => WatchSettings;
  signature: (diverged: boolean) => Promise<string>;
  startPass: () => Pass;
  log: (line: string) => void;
  notificationsDue: () => boolean;
  deliver: () => Promise<Delivery | null>;
};
export type WatchSummary = { passes: string[]; startedAt: string; endedAt: string; reason: string };
export type WatchResult = { watch: WatchSummary; report: RunQueueReport | null };

type WatchState = {
  passes: string[];
  report: RunQueueReport | null;
  count: number;
  failed: number;
  notice: string | null;
  baseline: string | null;
  unavailableAt: number | null;
  retryAt: number | null;
  idle: boolean;
  undelivered: Set<string>;
};

const UNAVAILABLE_RETRY_MINUTES = 15;
const MS_PER_MINUTE = 60_000;
const BACKOFF_BASE = 2;

export const UNAVAILABLE_RETRY_MS = UNAVAILABLE_RETRY_MINUTES * MS_PER_MINUTE;
export const WATCH_BACKOFF_CAP_SECONDS = 3600;
export const FIRST_PASS = "first pass";
export const STATE_CHANGED = "the watched state changed";
export const UNAVAILABLE_DUE = "unavailable tasks are due a retry";
export const TRYING_AGAIN = "trying again";

const MS_PER_SECOND = 1000;

export async function watchLoop(deps: WatchDeps): Promise<WatchResult> {
  const startedAt = deps.clock();
  const state: WatchState = {
    baseline: null,
    count: 0,
    failed: 0,
    idle: false,
    notice: null,
    passes: [],
    report: null,
    retryAt: null,
    unavailableAt: null,
    undelivered: new Set(),
  };
  let pending: string | null = FIRST_PASS;
  for (;;) {
    const settings = deps.settings();
    const interval = settings.intervalSeconds * MS_PER_SECOND;
    if (settings.problem !== null) {
      notify(
        state,
        deps,
        `the configuration does not load: ${settings.problem}; checking again in ${settings.intervalSeconds}s`,
      );
      await deps.wait(interval);
      continue;
    }
    const cause = pending ?? (await nextCause(state, deps));
    if (cause === null) {
      await deliverDue(state, deps);
      if (!state.idle) deps.log(`watching; next check in ${settings.intervalSeconds}s`);
      state.idle = true;
      await deps.wait(idleStep(state, deps, interval));
      continue;
    }
    pending = null;
    state.idle = false;
    const before = await deps.signature(diverged(state));
    state.count += 1;
    deps.log(`watch pass ${state.count} (${cause})`);
    const verdict = classifyPass(await deps.startPass().result);
    const ended = await settle(state, deps, verdict, { before, seconds: settings.intervalSeconds });
    if (ended !== null) return { report: state.report, watch: { ...ended, startedAt } };
    if (verdict.kind === "retry") {
      await deps.wait(interval);
      pending = TRYING_AGAIN;
    }
  }
}

async function settle(
  state: WatchState,
  deps: WatchDeps,
  verdict: PassVerdict,
  { before, seconds }: { before: string; seconds: number },
): Promise<Omit<WatchSummary, "startedAt"> | null> {
  if (verdict.kind === "refused") {
    const { error } = verdict;
    throw new Exit(error.message, error.hint ?? undefined, error.exitCode, { tag: error.tag });
  }
  const end = (reason: string) => ({ endedAt: deps.clock(), passes: state.passes, reason });
  if (verdict.kind === "retry") {
    notify(state, deps, `the pass was refused with ${verdict.cause}; trying again in ${seconds}s`);
    return null;
  }
  if (verdict.kind === "failed") {
    record(state, verdict.report);
    state.failed += 1;
    const delay = Math.min(seconds * BACKOFF_BASE ** (state.failed - 1), WATCH_BACKOFF_CAP_SECONDS);
    notify(state, deps, `${verdict.cause}; trying again in ${delay}s`);
    state.retryAt = Date.parse(deps.clock()) + delay * MS_PER_SECOND;
    state.baseline = await deps.signature(diverged(state));
    return null;
  }
  const { report } = verdict;
  record(state, report);
  state.failed = 0;
  state.retryAt = null;
  state.notice = null;
  for (const line of summary(state.count, report)) deps.log(line);
  if (verdict.kind === "stopped") return end(`the queue stopped: ${verdict.reason}`);
  state.baseline = didWork(report) ? before : await deps.signature(report.diverged);
  state.unavailableAt = leftUnavailable(report) ? Date.parse(deps.clock()) : null;
  return null;
}

async function nextCause(state: WatchState, deps: WatchDeps): Promise<string | null> {
  if ((await deps.signature(diverged(state))) !== state.baseline) return STATE_CHANGED;
  const now = Date.parse(deps.clock());
  if (state.retryAt !== null && now >= state.retryAt) return TRYING_AGAIN;
  if (state.unavailableAt === null) return null;
  return now - state.unavailableAt >= UNAVAILABLE_RETRY_MS ? UNAVAILABLE_DUE : null;
}

async function deliverDue(state: WatchState, deps: WatchDeps): Promise<void> {
  if (!deps.notificationsDue()) return;
  const delivery = await deps.deliver();
  if (delivery === null) return;
  if (delivery.delivered > 0) deps.log(`delivered ${delivery.delivered} queued notification(s)`);
  if (delivery.failures.length === 0) {
    state.undelivered.clear();
    return;
  }
  for (const { cause, warning } of delivery.failures) {
    if (state.undelivered.has(cause)) continue;
    state.undelivered.add(cause);
    deps.log(`a queued notification was not delivered: ${warning}`);
  }
}

function idleStep(state: WatchState, deps: WatchDeps, interval: number): number {
  if (state.retryAt === null) return interval;
  return Math.min(interval, state.retryAt - Date.parse(deps.clock()));
}

function record(state: WatchState, report: RunQueueReport | null): void {
  if (report === null) return;
  state.report = report;
  state.passes.push(report.run);
}

function diverged(state: WatchState): boolean {
  return state.report?.diverged ?? false;
}

function notify(state: WatchState, deps: WatchDeps, line: string): void {
  if (state.notice === line) return;
  state.notice = line;
  deps.log(line);
}

function summary(count: number, report: RunQueueReport): string[] {
  const outcomes = new Map<string, number>();
  for (const task of report.tasks) outcomes.set(task.outcome, (outcomes.get(task.outcome) ?? 0) + 1);
  const counts = [...outcomes].map(([outcome, n]) => `${n} ${outcome}`);
  const tasks = counts.length === 0 ? "no tasks" : counts.join(", ");
  return [
    `watch pass ${count}: run ${report.run} ${report.state}, ${tasks}`,
    ...tasksWaitingForPeople(report).flatMap(({ action }) =>
      action === null ? [] : [`In ${action.cwd}: ${action.command}`],
    ),
  ];
}

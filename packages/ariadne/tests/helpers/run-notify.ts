import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";
import { editConfig } from "./run";
import { runDirectory } from "./run-queue";

export type NotifyTask = {
  id: string;
  outcome: string;
  stage: string | null;
  reason: string | null;
  action: { cwd: string; command: string } | null;
  worktree: string | null;
  design: string | null;
};
export type NotifySummary = { state: string; reason: string | null; outcomes: Record<string, number> };
export type NotifyEvent = {
  version: number;
  kind: "task" | "run";
  run: string;
  root: string;
  branch: string;
  task: NotifyTask | null;
  summary: NotifySummary | null;
};
export type NotifySettings = { command: string[]; env?: string[]; timeoutSeconds?: number };
export type OutboxKey = {
  outcome: string;
  stage?: string | null;
  reason?: string | null;
  action?: { cwd: string; command: string } | null;
};
export type OutboxEntryFile = {
  event: NotifyEvent;
  attempts: number;
  lastAttempt: string | null;
  lastRun: string | null;
};
export type OutboxFile = { version: number; delivered: Record<string, OutboxKey>; pending: OutboxEntryFile[] };

export function outboxPath(repo: TestRepo): string {
  return join(runDirectory(repo), "notify.json");
}

export function readOutboxFile(repo: TestRepo): OutboxFile | null {
  const path = outboxPath(repo);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as OutboxFile) : null;
}

export function failingNotifier(repo: TestRepo, flag: string): string[] {
  return ["sh", "-c", `if [ -e '${flag}' ]; then cat > /dev/null; exit 1; fi; cat >> '${eventsFile(repo)}'`];
}

export function eventSummary(events: readonly NotifyEvent[]): (string | null)[][] {
  return events.map((event) => [event.kind, event.run, event.task?.id ?? null, event.task?.outcome ?? null]);
}

export function eventsFile(repo: TestRepo): string {
  return join(repo.parent, "notify-events.log");
}

export function appendingNotifier(repo: TestRepo, extra = ""): string[] {
  return ["sh", "-c", `cat >> '${eventsFile(repo)}'${extra.length === 0 ? "" : `; ${extra}`}`];
}

export function setNotify(repo: TestRepo, notify: NotifySettings): void {
  editConfig(repo, (config) => {
    config.run = { ...((config.run as Record<string, unknown> | undefined) ?? {}), notify };
  });
}

export function notifyEvents(repo: TestRepo): NotifyEvent[] {
  const file = eventsFile(repo);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as NotifyEvent);
}

export function taskEvents(events: readonly NotifyEvent[]): NotifyTask[] {
  return events.flatMap((event) => (event.task === null ? [] : [event.task]));
}

export function runEvents(events: readonly NotifyEvent[]): NotifyEvent[] {
  return events.filter((event) => event.kind === "run");
}

export function notifyLog(repo: TestRepo, run: string): string {
  return join(runDirectory(repo), "logs", run, "notify.log");
}

export function noOutcomes(): Record<string, number> {
  return { blocked: 0, integrated: 0, integration: 0, leftover: 0, running: 0, skipped: 0, unavailable: 0, waiting: 0 };
}

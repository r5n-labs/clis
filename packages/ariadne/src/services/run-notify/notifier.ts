import type { AriConfig, RunNotify } from "../../domain/types";
import type { Clock } from "../clock";
import { leaseIds } from "../run-queue/lease";
import type { RunPaths } from "../run-queue/paths";
import type { ReportTask, RunQueueReport } from "../run-queue/report-schema";
import { announced, runEvent } from "./events";
import {
  flushOutbox,
  forgetStarted,
  type OutboxEntry,
  queueRun,
  queueTask,
  readOutbox,
  withdrawRun,
  writeOutbox,
} from "./outbox";
import { type NotifyFailureCause, sendEvent } from "./send";

export type Notifier = {
  enabled: boolean;
  taskEntered: (entry: ReportTask) => void;
  taskStarted: (id: string) => void;
  runEnded: (done: ReadonlySet<string>) => void;
  flush: () => Promise<void>;
  interrupted: () => void;
  warnings: () => string[];
};
export type NotifierContext = {
  config: AriConfig;
  root: string;
  paths: RunPaths;
  clock: Clock;
  report: RunQueueReport;
};

type NotifierState = { closed: boolean; replaced: OutboxEntry[]; warning: string | null };

export const SILENT_NOTIFIER: Notifier = {
  enabled: false,
  flush: async () => undefined,
  interrupted: () => undefined,
  runEnded: () => undefined,
  taskEntered: () => undefined,
  taskStarted: () => undefined,
  warnings: () => [],
};

export function runNotifier(context: NotifierContext): Notifier {
  const notify = context.config.run.notify;
  return notify === undefined ? SILENT_NOTIFIER : configuredNotifier(context, notify);
}

function configuredNotifier(context: NotifierContext, notify: RunNotify): Notifier {
  const { clock, config, paths, report, root } = context;
  const opened = readOutbox(paths, report.run);
  const { outbox } = opened;
  const state: NotifierState = { closed: false, replaced: [], warning: opened.warning };
  const started = new Set<string>();
  const failures = new Map<NotifyFailureCause, string>();
  const send = { config, notify, paths, root, run: report.run };
  const persist = (): boolean => {
    if (state.closed) return true;
    const failed = writeOutbox(paths, outbox);
    state.warning ??= failed;
    return true;
  };
  return {
    enabled: true,
    flush: async () => {
      const { failure } = await flushOutbox(
        outbox,
        (event, heading) => sendEvent(send, event, heading),
        clock,
        report.run,
        persist,
      );
      if (failure !== null && !failures.has(failure.cause)) failures.set(failure.cause, failure.warning);
    },
    interrupted: () => {
      if (withdrawRun(outbox, report.run, state.replaced)) persist();
      state.closed = true;
    },
    runEnded: (done) => {
      const leased = new Set(leaseIds(paths));
      const listed = new Set(report.tasks.map((task) => task.id));
      const finished = (id: string): boolean => done.has(id) && !listed.has(id) && !leased.has(id);
      state.replaced = queueRun(outbox, runEvent(report), finished);
      persist();
    },
    taskEntered: (entry) => {
      if (!announced(entry.outcome)) return;
      if (queueTask(outbox, report, entry, started.delete(entry.id))) persist();
    },
    taskStarted: (id) => {
      if (!forgetStarted(outbox, id)) return;
      started.add(id);
      persist();
    },
    warnings: () => [...(state.warning === null ? [] : [state.warning]), ...failures.values()],
  };
}

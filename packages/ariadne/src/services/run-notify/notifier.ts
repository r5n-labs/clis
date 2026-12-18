import type { AriConfig, RunNotify } from "../../domain/types";
import type { Clock } from "../clock";
import { isInterrupted } from "../interrupts";
import type { RunPaths } from "../run-queue/paths";
import type { ReportTask, RunQueueReport, TaskOutcome } from "../run-queue/report-schema";
import { announced, earlierOutcomes, type NotifyEvent, runEvent, taskEvent } from "./events";
import { type NotifyFailureCause, sendEvent } from "./send";

export type Notifier = {
  enabled: boolean;
  taskEntered: (entry: ReportTask) => void;
  runEnded: () => void;
  flush: () => Promise<void>;
  warnings: () => string[];
};
export type NotifierContext = {
  config: AriConfig;
  root: string;
  paths: RunPaths;
  clock: Clock;
  report: RunQueueReport;
};

type Pending = { event: NotifyEvent; heading: string };

const SILENT: Notifier = {
  enabled: false,
  flush: async () => undefined,
  runEnded: () => undefined,
  taskEntered: () => undefined,
  warnings: () => [],
};

export function runNotifier(context: NotifierContext): Notifier {
  const notify = context.config.run.notify;
  return notify === undefined ? SILENT : configuredNotifier(context, notify);
}

function configuredNotifier(context: NotifierContext, notify: RunNotify): Notifier {
  const { clock, config, paths, report, root } = context;
  const earlier = earlierOutcomes(paths, report.run);
  const seen = new Map<string, TaskOutcome>();
  const pending: Pending[] = [];
  const failures = new Map<NotifyFailureCause, string>();
  const send = { config, notify, paths, root, run: report.run };
  return {
    enabled: true,
    flush: async () => {
      for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
        if (isInterrupted()) return;
        const failure = await sendEvent(send, next.event, next.heading);
        if (failure !== null && !failures.has(failure.cause)) failures.set(failure.cause, failure.warning);
      }
    },
    runEnded: () => {
      pending.push({ event: runEvent(report), heading: `[ari] ${clock()} run ${report.state}` });
    },
    taskEntered: (entry) => {
      if (seen.get(entry.id) === entry.outcome) return;
      seen.set(entry.id, entry.outcome);
      if (!announced(entry.outcome) || earlier.get(entry.id) === entry.outcome) return;
      pending.push({ event: taskEvent(report, entry), heading: `[ari] ${clock()} task ${entry.id} ${entry.outcome}` });
    },
    warnings: () => [...failures.values()],
  };
}

import { errorCode, errorMessage } from "@r5n/cli-core";
import type { AriConfig, RunNotify } from "../../domain/types";
import type { Clock } from "../clock";
import { isInterrupted, onInterrupt } from "../interrupts";
import { currentProcess } from "../process-identity";
import { releaseRunLock, takeFreeRunLock } from "../run-queue/lock";
import { notifyOutboxPath, type RunPaths } from "../run-queue/paths";
import { reportRuns } from "../run-queue/report";
import { flushOutbox, readQueuedOutbox, storeOutbox } from "./outbox";
import { type NotifyFailure, sendEvent } from "./send";

export type Delivery = { delivered: number; failures: NotifyFailure[] };
export type DeliveryContext = { config: AriConfig; root: string; paths: RunPaths; clock: Clock };

type Taken = { kind: "taken" } | { kind: "held" } | { kind: "failed"; failure: NotifyFailure };

const NOTHING_DELIVERED = 0;

export async function deliverQueued(context: DeliveryContext): Promise<Delivery | null> {
  const { config, paths } = context;
  const notify = config.run.notify;
  const run = reportRuns(paths.reports).at(-1);
  if (notify === undefined || run === undefined || isInterrupted()) return null;
  const taken = takeLock(context, run);
  if (taken.kind === "held") return null;
  if (taken.kind === "failed") return { delivered: NOTHING_DELIVERED, failures: [taken.failure] };
  const release = onInterrupt(() => releaseRunLock(paths, run));
  const unlocked: { failure: NotifyFailure | null } = { failure: null };
  const delivery = await sendQueued(context, notify, run).finally(() => {
    try {
      unlocked.failure = freeLock(paths, run);
    } finally {
      release();
    }
  });
  return unlocked.failure === null ? delivery : withFailure(delivery, unlocked.failure);
}

async function sendQueued(context: DeliveryContext, notify: RunNotify, run: string): Promise<Delivery | null> {
  const { clock, config, paths, root } = context;
  const outbox = readQueuedOutbox(paths);
  if (outbox === null) return null;
  const unwritable = { failure: unwritten(paths, storeOutbox(paths, outbox)) };
  if (unwritable.failure !== null) return { delivered: NOTHING_DELIVERED, failures: [unwritable.failure] };
  const save = (): boolean => {
    const failed = unwritten(paths, storeOutbox(paths, outbox));
    unwritable.failure ??= failed;
    return failed === null;
  };
  const send = { config, notify, paths, root, run };
  const { delivered, failure } = await flushOutbox(
    outbox,
    (event, heading) => sendEvent(send, event, heading),
    clock,
    null,
    save,
  );
  return { delivered, failures: [failure, unwritable.failure].filter((item) => item !== null) };
}

function freeLock(paths: RunPaths, run: string): NotifyFailure | null {
  try {
    releaseRunLock(paths, run);
    return null;
  } catch (error) {
    if (errorCode(error) === undefined) throw error;
    return {
      cause: "lock",
      warning: `${paths.lock} cannot be removed (${errorMessage(error)}); the watch no longer holds it, so remove it by hand`,
    };
  }
}

function withFailure(delivery: Delivery | null, failure: NotifyFailure): Delivery {
  return { delivered: delivery?.delivered ?? NOTHING_DELIVERED, failures: [...(delivery?.failures ?? []), failure] };
}

function takeLock({ clock, config, paths, root }: DeliveryContext, run: string): Taken {
  const me = currentProcess();
  const fields = { branch: config.run.branch, pid: me.pid, root, run, start: me.start, startedAt: clock() };
  try {
    return takeFreeRunLock(paths, fields) ? { kind: "taken" } : { kind: "held" };
  } catch (error) {
    if (errorCode(error) === undefined) throw error;
    return {
      failure: { cause: "lock", warning: `${paths.lock} cannot be created (${errorMessage(error)})` },
      kind: "failed",
    };
  }
}

function unwritten(paths: RunPaths, cause: string | null): NotifyFailure | null {
  if (cause === null) return null;
  return {
    cause: "queue",
    warning: `${notifyOutboxPath(paths)} cannot be written (${cause}); the watch sends no queued notification until it can`,
  };
}

import { hostname } from "node:os";
import { errorMessage } from "@r5n/cli-core";
import { version } from "../../package.json";
import { type Alert, createAlertQueue, createSinks, fileAlertStore } from "../alerts";
import { loadConfig } from "../config/load";
import { connectGitHub } from "../github";
import { checkOffline, OFFLINE_AFTER_MS, reconcileStale } from "./github-checks";
import type { RestartSettings, Track } from "./policy";
import { superviseRunners } from "./tick";

export { acquireSupervisorLock } from "./lock";

export type SuperviseOptions = {
  checkIntervalMs: number;
  emit(line: string): void;
  home: string;
  intervalMs: number;
  now?: () => number;
  offlineAfterMs?: number;
  once: boolean;
  reconcileIntervalMs: number;
  settings?: RestartSettings;
  signal: AbortSignal;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
};

export type SuperviseSummary = { passes: number };

export function sleepUntilAborted(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}

export async function supervise(options: SuperviseOptions): Promise<SuperviseSummary> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? sleepUntilAborted;
  const tracks = new Map<string, Track>();
  const offlineSince = new Map<string, number>();
  const due = { check: 0, reconcile: 0 };
  let passes = 0;

  while (!options.signal.aborted) {
    passes++;
    const forced = options.once;
    try {
      await pass({ ...options, now }, { forced, offlineSince, tracks }, due);
    } catch (error) {
      options.emit(`pass failed: ${errorMessage(error)}`);
    }
    if (options.once) break;
    await sleep(options.intervalMs, options.signal);
  }
  return { passes };
}

type PassState = { forced: boolean; offlineSince: Map<string, number>; tracks: Map<string, Track> };

async function pass(
  options: SuperviseOptions & { now: () => number },
  state: PassState,
  due: { check: number; reconcile: number },
): Promise<void> {
  const config = loadConfig(options.home);
  if (config.failure) {
    options.emit(`cannot read the config: ${config.failure.message}`);
    return;
  }

  const queue = createAlertQueue({
    host: hostname(),
    sinks: createSinks(config.get("alerts"), { env: process.env, version }),
    store: fileAlertStore(options.home),
  });
  const raise = (alert: Alert): void => queue.raise(alert);
  const report = await superviseRunners({
    config,
    emit: options.emit,
    now: options.now,
    raise,
    settings: options.settings,
    tracks: state.tracks,
  });

  const connection = connectGitHub(config.get("credentials"), process.env);
  const at = options.now();
  if (options.checkIntervalMs > 0 && (state.forced || at >= due.check)) {
    due.check = at + options.checkIntervalMs;
    await guarded(options, "offline check", () =>
      checkOffline({
        alive: report.alive,
        config,
        connection,
        emit: options.emit,
        now: options.now,
        offlineAfterMs: options.offlineAfterMs ?? OFFLINE_AFTER_MS,
        offlineSince: state.offlineSince,
        raise,
      }),
    );
  }
  if (options.reconcileIntervalMs > 0 && (state.forced || at >= due.reconcile)) {
    due.reconcile = at + options.reconcileIntervalMs;
    await guarded(options, "reconcile", () => reconcileStale({ config, connection, emit: options.emit }));
  }

  await guarded(options, "alert delivery", () => queue.deliver());
}

async function guarded(options: SuperviseOptions, what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    options.emit(`${what} failed: ${errorMessage(error)}`);
  }
}

import { Exit } from "@r5n/cli-core";
import { DEFAULT_RUN_BRANCH, RUN_DEFAULTS } from "../../domain/config";
import type { AriConfig } from "../../domain/types";
import type { Clock } from "../clock";
import { isInterrupted, onInterrupt } from "../interrupts";
import { deliverQueued } from "../run-notify/deliver";
import { notificationsDue } from "../run-notify/outbox";
import { reasonOf } from "../run-queue/git";
import { canonical, runPaths } from "../run-queue/paths";
import { readConfig } from "../store";
import { type WatchResult, type WatchSettings, watchLoop } from "./loop";
import { type Pass, type PassOptions, type PassResult, startPass } from "./pass";
import { watchSignature } from "./signature";

export type WatchOptions = PassOptions & { clock: Clock; intervalSeconds?: number };

type Known = { branch: string; intervalSeconds: number; config: AriConfig | null };

const LINE_PREFIX = "ari run: ";
const NEVER: Promise<never> = new Promise(() => undefined);

export async function runWatch(launch: string, options: WatchOptions): Promise<WatchResult> {
  const root = canonical(launch);
  const paths = await runPaths(root);
  const known: Known = { branch: DEFAULT_RUN_BRANCH, config: null, intervalSeconds: RUN_DEFAULTS.watchIntervalSeconds };
  const active: { pass: Pass | null } = { pass: null };
  const release = onInterrupt(() => active.pass?.stop());
  const { agent, clock, model, workers } = options;
  try {
    return await watchLoop({
      clock,
      deliver: async () => (known.config === null ? null : deliverQueued({ clock, config: known.config, paths, root })),
      log: (line) => process.stderr.write(`${LINE_PREFIX}${line}\n`),
      notificationsDue: () => known.config?.run.notify !== undefined && notificationsDue(paths, Date.parse(clock())),
      settings: () => settingsOf(root, options.intervalSeconds, known),
      signature: (diverged) => watchSignature({ branch: known.branch, diverged, paths, root }),
      startPass: () => {
        if (isInterrupted()) return { result: NEVER, stop: async () => undefined };
        const pass = startPass(root, { agent, model, workers });
        active.pass = pass;
        return { result: pass.result.then((result) => settled(active, result)), stop: pass.stop };
      },
      wait: (ms) => Bun.sleep(ms),
    });
  } finally {
    release();
  }
}

function settled(active: { pass: Pass | null }, result: PassResult): Promise<PassResult> | PassResult {
  if (isInterrupted()) return NEVER;
  active.pass = null;
  return result;
}

function settingsOf(root: string, flag: number | undefined, known: Known): WatchSettings {
  try {
    const config = readConfig(root);
    known.branch = config.run.branch;
    known.intervalSeconds = config.run.watchIntervalSeconds;
    known.config = config;
    return { intervalSeconds: flag ?? known.intervalSeconds, problem: null };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    known.config = null;
    return { intervalSeconds: flag ?? known.intervalSeconds, problem: reasonOf(error) };
  }
}

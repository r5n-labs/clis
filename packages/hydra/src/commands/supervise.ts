import { args, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { homeOf } from "../home";
import { positiveInteger, wholeNumber } from "../schema";
import { acquireSupervisorLock, supervise } from "../supervisor";
import { OFFLINE_AFTER_MS } from "../supervisor/github-checks";
import { requireProfiles } from "../utils";

const DEFAULT_INTERVAL_SECONDS = 15;
const DEFAULT_CHECK_MINUTES = 5;
const DEFAULT_RECONCILE_MINUTES = 60;
const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const OFFLINE_AFTER_MINUTES = OFFLINE_AFTER_MS / MS_PER_MINUTE;

export const superviseCommand = defineCommand({
  name: "supervise",
  description: "Keep the runners that should be running alive, and watch them on GitHub, until stopped",
  tier: "internal",
  args: args({
    checkInterval: {
      default: DEFAULT_CHECK_MINUTES,
      description: "Minutes between checks of what GitHub shows for each runner; 0 turns them off",
      type: "number",
    },
    interval: {
      default: DEFAULT_INTERVAL_SECONDS,
      description: "Seconds between looks at the runner processes",
      type: "number",
    },
    offlineAfter: {
      default: OFFLINE_AFTER_MINUTES,
      description: "Minutes a running runner may show offline on GitHub before it is restarted",
      type: "number",
    },
    once: { default: false, description: "Look once, act, and exit", type: "boolean" },
    reconcileInterval: {
      default: DEFAULT_RECONCILE_MINUTES,
      description: "Minutes between deletions of stale registrations; 0 turns them off",
      type: "number",
    },
  }),
  examples: ["hydra supervise", "hydra supervise --interval 30 --reconcile-interval 0", "hydra supervise --once"],
  run: async (ctx) => {
    requireProfiles(ctx.config);
    const home = homeOf(ctx.config);
    const options = {
      checkIntervalMs: minutes(ctx.args.checkInterval, "--check-interval", true),
      intervalMs: seconds(ctx.args.interval, "--interval"),
      offlineAfterMs: minutes(ctx.args.offlineAfter, "--offline-after", false),
      reconcileIntervalMs: minutes(ctx.args.reconcileInterval, "--reconcile-interval", true),
    };

    const release = await acquireSupervisorLock(home);
    const controller = new AbortController();
    const stop = (): void => controller.abort();
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
    const emit = (line: string): void => void process.stdout.write(`${new Date().toISOString()} ${line}\n`);
    try {
      emit(`supervising ${home} every ${ctx.args.interval}s; runners keep running if this stops`);
      await supervise({ ...options, emit, home, once: ctx.args.once, signal: controller.signal });
      emit("stopped");
    } finally {
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
      await release();
    }
  },
});

function seconds(value: number, flag: string): number {
  return whole(value, flag, positiveInteger, "positive") * MS_PER_SECOND;
}

function minutes(value: number, flag: string, allowZero: boolean): number {
  return (
    whole(value, flag, allowZero ? wholeNumber(0) : positiveInteger, allowZero ? "non-negative" : "positive") *
    MS_PER_MINUTE
  );
}

function whole(value: number, flag: string, schema: (input: unknown) => number, kind: string): number {
  try {
    return schema(value);
  } catch {
    throw new UsageError(`${flag} must be a ${kind} whole number`);
  }
}

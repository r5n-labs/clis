import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Delivery } from "../../src/services/run-notify/deliver";
import type { RunQueueReport } from "../../src/services/run-queue/report-schema";
import type { WatchDeps } from "../../src/services/run-watch/loop";
import type { PassResult } from "../../src/services/run-watch/pass";
import { spawnAri } from "./cli";
import type { TestRepo } from "./git-repo";
import { runDirectory } from "./run-queue";

export type WatchProcess = {
  child: Bun.Subprocess<"ignore", "pipe", "pipe">;
  stderr: () => string;
  waitForStderr: (text: string, count?: number) => Promise<void>;
  ended: () => Promise<{ exitCode: number; stdout: string; stderr: string }>;
};
export type FakeWatch = {
  deps: WatchDeps;
  lines: string[];
  waits: number[];
  reads: () => number;
  starts: { at: number; diverged: boolean }[];
  divergedReads: boolean[];
  now: () => number;
  setSignature: (value: string) => void;
  setProblem: (problem: string | null) => void;
  deliveries: number[];
  setNotificationsDue: (due: () => boolean) => void;
  setDeliver: (deliver: () => Delivery | null) => void;
};
export type ScriptedPass = PassResult | (() => PassResult);

export const IDLE_PREFIX = "ari run: watching; next check in";
export const STOPPED = new Error("the fake watch ran out of waits");

const WATCH_POLL_MS = 50;
const WATCH_POLLS = 1200;
const START_MS = Date.parse("2026-12-11T10:00:00.000Z");
const COUNT_ONE = 1;
const DEFAULT_INTERVAL_SECONDS = 60;

export function startWatch(repo: TestRepo, args: readonly string[], env: Record<string, string> = {}): WatchProcess {
  const child = spawnAri(repo, ["run", "--all", "--watch", ...args], { env });
  const buffers = { stderr: "", stdout: "" };
  const decoder = { stderr: new TextDecoder(), stdout: new TextDecoder() };
  const drain = async (name: "stderr" | "stdout"): Promise<void> => {
    for await (const chunk of child[name]) buffers[name] += decoder[name].decode(chunk, { stream: true });
  };
  const drained = Promise.all([drain("stderr"), drain("stdout")]);
  const occurrences = (text: string): number => buffers.stderr.split(text).length - 1;
  return {
    child,
    ended: async () => {
      const exitCode = await child.exited;
      await drained;
      return { exitCode, stderr: buffers.stderr, stdout: buffers.stdout };
    },
    stderr: () => buffers.stderr,
    waitForStderr: async (text, count = COUNT_ONE) => {
      for (let poll = 0; poll < WATCH_POLLS; poll++) {
        if (occurrences(text) >= count) return;
        if (child.exitCode !== null) break;
        await Bun.sleep(WATCH_POLL_MS);
      }
      throw new Error(`timed out waiting for ${JSON.stringify(text)} on stderr:\n${buffers.stderr}`);
    },
  };
}

export function reportCount(repo: TestRepo): number {
  const reports = join(runDirectory(repo), "reports");
  return existsSync(reports) ? readdirSync(reports).length : 0;
}

export function allReports(repo: TestRepo): RunQueueReport[] {
  const reports = join(runDirectory(repo), "reports");
  if (!existsSync(reports)) return [];
  return readdirSync(reports)
    .sort()
    .flatMap((name) => {
      try {
        return [JSON.parse(readFileSync(join(reports, name), "utf8")) as RunQueueReport];
      } catch {
        return [];
      }
    });
}

export function fakeWatch(
  passes: readonly ScriptedPass[],
  options: { intervalSeconds?: number; waits?: number; onWait?: (count: number) => void } = {},
): FakeWatch {
  const clock = { ms: START_MS };
  const state = { problem: null as string | null, reads: 0, signature: "initial" };
  const lines: string[] = [];
  const waits: number[] = [];
  const starts: FakeWatch["starts"] = [];
  const divergedReads: boolean[] = [];
  const budget = options.waits ?? passes.length + 2;
  const queue = [...passes];
  const deliveries: number[] = [];
  const notifications = { deliver: (): Delivery | null => ({ delivered: 0, failures: [] }), due: (): boolean => false };
  const deps: WatchDeps = {
    clock: () => new Date(clock.ms).toISOString(),
    deliver: async () => {
      deliveries.push(clock.ms);
      return notifications.deliver();
    },
    log: (line) => lines.push(line),
    notificationsDue: () => notifications.due(),
    settings: () => ({ intervalSeconds: options.intervalSeconds ?? DEFAULT_INTERVAL_SECONDS, problem: state.problem }),
    signature: async (diverged) => {
      state.reads += 1;
      divergedReads.push(diverged);
      return state.signature;
    },
    startPass: () => {
      const next = queue.shift();
      if (next === undefined) throw new Error("the fake watch started more passes than scripted");
      starts.push({ at: clock.ms, diverged: divergedReads.at(-1) ?? false });
      const result = typeof next === "function" ? next() : next;
      return { result: Promise.resolve(result), stop: async () => undefined };
    },
    wait: async (ms) => {
      if (waits.length >= budget) throw STOPPED;
      waits.push(ms);
      clock.ms += ms;
      options.onWait?.(waits.length);
    },
  };
  return {
    deliveries,
    deps,
    divergedReads,
    lines,
    now: () => clock.ms,
    reads: () => state.reads,
    setDeliver: (deliver) => {
      notifications.deliver = deliver;
    },
    setNotificationsDue: (due) => {
      notifications.due = due;
    },
    setProblem: (problem) => {
      state.problem = problem;
    },
    setSignature: (value) => {
      state.signature = value;
    },
    starts,
    waits,
  };
}

export function reportOf(overrides: Partial<RunQueueReport> = {}): RunQueueReport {
  return {
    branch: "ari/integration",
    diverged: false,
    drafts: [],
    endedAt: "2026-12-11T10:00:01.000Z",
    kept: [],
    notOnBranch: [],
    reason: null,
    recovered: [],
    root: "/work/project",
    run: "20261211T100000000Z",
    startedAt: "2026-12-11T10:00:00.000Z",
    state: "finished",
    tasks: [],
    tip: null,
    version: 1,
    waitingOn: [],
    warnings: [],
    workers: 1,
    ...overrides,
  };
}

export function taskEntry(
  id: string,
  outcome: RunQueueReport["tasks"][number]["outcome"],
  turnCount: number,
): RunQueueReport["tasks"][number] {
  return {
    action: null,
    branch: null,
    changed: false,
    commit: null,
    costUsd: null,
    design: null,
    durationMs: 0,
    id,
    interruptedLog: null,
    log: null,
    outcome,
    reason: null,
    stage: null,
    tail: null,
    tokens: null,
    turnCount,
    usageTurns: 0,
    worker: null,
    worktree: null,
  };
}

export function reportPass(overrides: Partial<RunQueueReport> = {}): PassResult {
  return { kind: "report", report: reportOf(overrides) };
}

export function errorPass(tag: string, exitCode = 1, message = `${tag} refused the pass`): PassResult {
  return { error: { exitCode, hint: `Fix ${tag}`, message, tag }, kind: "error" };
}

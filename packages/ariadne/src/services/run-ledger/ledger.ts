import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { UsageParserName } from "../../domain/usage-parsers";
import { type Clock, systemClock } from "../clock";
import { isTimestampId } from "../ledger-files";
import { RUN_VARIABLE } from "../run-marker";
import { processLogPath, type RunPaths, runLogDirectory, runPaths } from "../run-queue/paths";
import { readActive, stateDirectory } from "../store";
import {
  type LogWriter,
  openLog,
  type ProcessExitFields,
  type ProcessRecorder,
  type RecordedProcess,
  startFailed,
} from "./output";
import { appendLaunch, appendTurn, openTaskTurn, privateDirectory, readTurns, turnsFileExists } from "./turns";
import { type LaunchLine, type LineBase, type ProcessRole, type SettledOutcome, TURNS_VERSION } from "./turns-schema";
import { usageParser } from "./usage";

const AGENT_START_FAILED = "AgentStartFailed";

export type Ledger = {
  paths: RunPaths;
  run: string;
  task: string;
  turn: number | null;
  reviews: number[];
  clock: Clock;
};
export type LaunchFields = {
  stage: string;
  agent: string;
  model: string | null;
  command: string[];
  attempts: number;
  cwd: string;
};
export type SettledFields = {
  turn: number | null;
  stage: string;
  outcome: SettledOutcome;
  attempts: number;
  tree: string | null;
  failing: string[];
  fault: number | null;
};

export function runLedger(paths: RunPaths, run: string, task: string, clock: Clock = systemClock): Ledger {
  return { clock, paths, reviews: [], run, task, turn: null };
}

export async function ledgerFromEnvironment(
  root: string,
  task: string | null,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<Ledger | null> {
  const run = environment[RUN_VARIABLE] ?? "";
  if (!isTimestampId(run)) return null;
  const id = await taskOf(root, task);
  return id === null ? null : await openTurnLedger(root, run, id);
}

async function taskOf(root: string, task: string | null): Promise<string | null> {
  if (task !== null) return task;
  try {
    return readActive(await stateDirectory(root))?.task ?? null;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function openTurnLedger(root: string, run: string, task: string): Promise<Ledger | null> {
  try {
    const paths = await runPaths(root);
    if (!turnsFileExists(paths, run)) return null;
    const open = openTaskTurn(readTurns(paths, run), task);
    return open === null ? null : { ...runLedger(paths, run, task), turn: open.n };
  } catch {
    return null;
  }
}

export function taskRecorder(
  ledger: Ledger,
  fields: LaunchFields,
  usage: UsageParserName | null,
  onLaunch: (n: number) => void,
): ProcessRecorder {
  return recorder(ledger, "task", null, fields, (n) => {
    onLaunch(n);
    return usage === null ? null : usageParser(usage);
  });
}

export function reviewRecorder(ledger: Ledger, fields: LaunchFields): ProcessRecorder {
  return recorder(ledger, "review", ledger.turn, fields, (n) => {
    ledger.reviews.push(n);
    return null;
  });
}

export function closeOpenReviews(ledger: Ledger, turn: number): void {
  const lines = readTurns(ledger.paths, ledger.run);
  const ended = new Set(lines.flatMap((line) => (line.type === "exit" && line.task === ledger.task ? [line.n] : [])));
  for (const line of lines) {
    if (line.type !== "launch" || line.task !== ledger.task || line.role !== "review" || line.turn !== turn) continue;
    if (ended.has(line.n)) continue;
    appendTurn(ledger.paths, {
      ...base(ledger),
      durationMs: null,
      error: null,
      exitCode: null,
      interrupted: true,
      n: line.n,
      outputBytes: 0,
      pgid: null,
      pid: null,
      role: "review",
      signal: null,
      start: null,
      timedOut: false,
      truncated: false,
      type: "exit",
      usage: null,
    });
  }
}

export function recordSettled(ledger: Ledger, fields: SettledFields): void {
  appendTurn(ledger.paths, { ...base(ledger), ...fields, type: "settled" });
}

function recorder(
  ledger: Ledger,
  role: ProcessRole,
  turn: number | null,
  fields: LaunchFields,
  launched: (n: number) => RecordedProcess["parser"],
): ProcessRecorder {
  return {
    launch: () => {
      privateDirectory(ledger.paths.logs);
      privateDirectory(runLogDirectory(ledger.paths, ledger.run));
      const line = appendLaunch(ledger.paths, { ...base(ledger), ...fields, role, turn, type: "launch" }, (n) =>
        processLogPath(ledger.paths, ledger.run, ledger.task, n, role === "review"),
      );
      const log = openRecordedLog(ledger, line, role);
      const parser = launched(line.n);
      return {
        exit: (result: ProcessExitFields) =>
          appendTurn(ledger.paths, {
            ...base(ledger),
            ...result,
            interrupted: false,
            n: line.n,
            role,
            type: "exit",
            usage: role === "review" ? null : result.usage,
          }),
        log,
        parser,
      };
    },
  };
}

function openRecordedLog(ledger: Ledger, line: LaunchLine, role: ProcessRole): LogWriter {
  try {
    return openLog(line.log);
  } catch (error) {
    appendTurn(ledger.paths, {
      ...base(ledger),
      ...startFailed(error),
      interrupted: false,
      n: line.n,
      role,
      type: "exit",
    });
    throw new Exit(
      `Agent "${line.agent}" could not start: its log ${line.log} could not be opened for task ${ledger.task}`,
      "Check that the run's log directory is writable and has free space, then run again",
      FAILURE_EXIT_CODE,
      { cause: error, tag: AGENT_START_FAILED },
    );
  }
}

function base(ledger: Ledger): LineBase {
  return { at: ledger.clock(), run: ledger.run, task: ledger.task, v: TURNS_VERSION };
}

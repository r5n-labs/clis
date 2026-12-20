import { dirname } from "node:path";
import { Exit, type Suggestion } from "@r5n/cli-core";
import { findConfig, loadConfig } from "../config/loader";
import type { LoadedConfig } from "../config/types";
import { endpointIdentity, missingCredentials } from "../providers/create-evaluator";
import { resolveModel } from "../providers/models";
import { shellCommand } from "../reports/shell";
import { type LockState, type ReviewState, readReviewState } from "./state";

const MAX_SUGGESTIONS = 3;
const INVALID_URL_TAG = "InvalidApiUrl";
const LOCK_REASON = "Another argus process (a run or a verdict import) holds cache/run.lock";
const RECLAIM_REASON =
  "Another argus process is replacing a stale cache/run.lock, or an earlier one left cache/run.lock.reclaim behind (remove it only when no argus process is running)";
const LOCKED_REASONS: Partial<Record<LockState, string>> = { live: LOCK_REASON, reclaiming: RECLAIM_REASON };

type Environment = Record<string, string | undefined>;
type Rule = (state: ReviewState) => Suggestion | undefined;

function withBase(loaded: LoadedConfig, command: string[]): string {
  return shellCommand(loaded.config.questions.changes.length ? [...command, "--base", "HEAD"] : command);
}

function credentialsNote(loaded: LoadedConfig, env: Environment): string {
  const missing = missingCredentials(loaded.config.model, env);
  return missing.length ? `; argus run needs ${missing.join(" and ")}` : "";
}

function invalidEndpoint(loaded: LoadedConfig, env: Environment): Suggestion | undefined {
  try {
    endpointIdentity(loaded.config.model, env);
    return undefined;
  } catch (error) {
    if (!(error instanceof Exit) || error._tag !== INVALID_URL_TAG) throw error;
    const variable = resolveModel(loaded.config.model).urlVariable;
    return { command: withBase(loaded, ["argus", "run", "--dry-run"]), reason: `Fix or unset ${variable}` };
  }
}

function rules(loaded: LoadedConfig, env: Environment): Rule[] {
  const dryRun = withBase(loaded, ["argus", "run", "--dry-run"]);
  const run = withBase(loaded, ["argus", "run"]);
  const credentials = credentialsNote(loaded, env);
  return [
    () => invalidEndpoint(loaded, env),
    ({ journals, lock }) =>
      journals || lock === "stale"
        ? {
            command: run,
            reason: `An earlier run was interrupted; run restores its saved answers and resumes${credentials}`,
          }
        : undefined,
    ({ evaluations }) =>
      evaluations
        ? undefined
        : { command: dryRun, reason: `Nothing evaluated yet; preview the requests${credentials}` },
    ({ lastRun }) =>
      lastRun?.pending
        ? { command: run, reason: `${lastRun.pending} checks were still pending after the last run${credentials}` }
        : undefined,
    ({ lastRun }) =>
      lastRun?.blocked
        ? {
            command: "argus config set maxRequestBytes <n>",
            reason: `${lastRun.blocked} checks were blocked by the request limit; raise it or narrow contextFiles`,
          }
        : undefined,
    ({ completedTemplate }) =>
      completedTemplate === undefined
        ? undefined
        : {
            command: shellCommand(["argus", "report", "verify", completedTemplate]),
            reason: "Filled verdicts are waiting to be imported",
          },
    ({ openCandidates }) =>
      openCandidates
        ? { command: "argus report export 1", reason: "The latest snapshot has open candidates" }
        : undefined,
    ({ evaluations, snapshot }) =>
      evaluations && !snapshot
        ? {
            command: withBase(loaded, ["argus", "report", "create"]),
            reason: "Answers are cached but no snapshot exists",
          }
        : undefined,
  ];
}

function lockedSuggestion(loaded: LoadedConfig, state: ReviewState, reason: string): Suggestion {
  return state.snapshot
    ? { command: "argus report list", reason: `${reason}; read the latest snapshot meanwhile` }
    : { command: withBase(loaded, ["argus", "run", "--dry-run"]), reason: `${reason}; a dry run takes no lock` };
}

function uniqueCommands(suggestions: readonly Suggestion[]): Suggestion[] {
  const seen = new Set<string>();
  return suggestions.filter(({ command }) => {
    if (seen.has(command)) return false;
    seen.add(command);
    return true;
  });
}

export function argusSuggestions(cwd: string, env: Environment = process.env): Suggestion[] {
  const path = findConfig(cwd);
  if (path === undefined)
    return [
      {
        command: "argus init",
        reason: "No .argus/config.json here or in a parent directory (or pass --config <path> to each command)",
      },
    ];
  try {
    const loaded = loadConfig(path);
    const state = readReviewState(dirname(path));
    const lockedReason = LOCKED_REASONS[state.lock];
    if (lockedReason !== undefined) return [lockedSuggestion(loaded, state, lockedReason)];
    const matches = rules(loaded, env).flatMap((rule) => rule(state) ?? []);
    return uniqueCommands(matches).slice(0, MAX_SUGGESTIONS);
  } catch {
    return [];
  }
}

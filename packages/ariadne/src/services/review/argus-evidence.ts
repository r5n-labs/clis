import { realpathSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { type ArgusMode, argusArgv, argusVariables, type ReviewArgus } from "../../domain/review-argus";
import type { AriConfig } from "../../domain/types";
import { type AgentProcessResult, minimalEnvironment, runTrustedProcess } from "../agent-process";
import type { ArgusSection } from "./argus-prompt";
import { type ArgusCandidate, type ArgusCounts, readArgusOutput } from "./argus-report";
import { locateArgusConfig, requireQuietState } from "./argus-state";

export type ArgusEvidenceInput = {
  root: string;
  config: AriConfig;
  argus: ReviewArgus;
  base: string;
  changedFiles: readonly string[];
  explicit: boolean;
  notify?: (message: string) => void;
};
export type ArgusEvidence = {
  mode: ArgusMode;
  used: boolean;
  candidates: ArgusCandidate[];
  counts: ArgusCounts;
  warnings: string[];
};
export type ArgusSummary = {
  mode: ArgusMode;
  used: boolean;
  candidates: number;
  included: number;
  omitted: number;
  checked: number;
  pending: number;
  blocked: number;
  modelRequestsAllowed: boolean;
  warnings: string[];
};

export const ARGUS_START_FAILED = "ArgusStartFailed";

const FAILURE_EXIT_CODE = 1;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const MAX_ONLY_FILES = 500;
const NO_COUNTS: ArgusCounts = { blocked: 0, checked: 0, pending: 0 };
const GLOB_CHARACTERS = /[\\*?[\]{}()!@+,#]/g;
const SENT_NOTICE = "argus (run) was allowed to send the source of the changed files to its model endpoint";
const SUCCESS = 0;
const BLOCKED = 1;

export async function collectArgusEvidence(input: ArgusEvidenceInput): Promise<ArgusEvidence> {
  const { argus, changedFiles, root } = input;
  const only = argus.mode === "run" ? limitedFiles(changedFiles) : { files: [], warnings: [] };
  const nothingToAsk = argus.mode === "run" ? only.files.length === 0 : changedFiles.length === 0;
  if (nothingToAsk) return evidence(argus.mode, true, [], NO_COUNTS, []);
  const located = locateArgusConfig(root, argus.config);
  if (located.location === null) return unavailable(input, located.problem);
  await requireQuietState(root, located.location);
  const argv = argusArgv(argus, {
    base: input.base,
    configPath: located.location.configPath,
    only: only.files.map(escapeGlob).join("\n"),
  });
  if (argus.mode === "run") input.notify?.(modelNotice(argus.limit));
  const seconds = argus.timeoutSeconds ?? input.config.checkTimeoutSeconds;
  const started = await startArgus(input, argv, seconds);
  if (typeof started === "string") return unavailable(input, started);
  if (started.timedOut) return unavailable(input, `argus did not finish within ${seconds} seconds`);
  if (started.overflowed) return unavailable(input, `argus printed more than ${MAX_OUTPUT_BYTES} bytes`);
  const reading = readArgusOutput(started.stdout, new Set(changedFiles));
  if (reading.kind === "failure") return unavailable(input, `argus failed: ${reading.message}`);
  if (reading.kind === "invalid" || ![SUCCESS, BLOCKED].includes(started.exitCode)) {
    return unavailable(input, `argus exited with ${started.exitCode} and did not print its JSON report`);
  }
  if (!sameDirectory(reading.root, root)) {
    return unavailable(input, `its project root ${reading.root} is not the root of this repository`);
  }
  return evidence(argus.mode, true, reading.candidates, reading.counts, only.warnings);
}

export function summarise(found: ArgusEvidence, section: ArgusSection | null): ArgusSummary {
  const included = section?.included ?? 0;
  return {
    blocked: found.counts.blocked,
    candidates: found.candidates.length,
    checked: found.counts.checked,
    included,
    mode: found.mode,
    modelRequestsAllowed: found.used && found.mode === "run",
    omitted: found.candidates.length - included,
    pending: found.counts.pending,
    used: found.used,
    warnings: found.warnings,
  };
}

async function startArgus(
  input: ArgusEvidenceInput,
  argv: string[],
  seconds: number,
): Promise<AgentProcessResult | string> {
  try {
    return await runTrustedProcess(argv, {
      action: "start argus to collect review evidence",
      cwd: input.root,
      environment: minimalEnvironment(argusVariables(input.argus.mode)),
      maxCaptureBytes: MAX_OUTPUT_BYTES,
      reapGroup: true,
      startFailure: (program, cause) =>
        new Exit(`argus could not start: ${program}`, "Install argus or fix review.argus.command", FAILURE_EXIT_CODE, {
          cause,
          tag: ARGUS_START_FAILED,
        }),
      stdout: "capture",
      timeoutSeconds: seconds,
      trust: { config: input.config, root: input.root },
    });
  } catch (error) {
    if (error instanceof Exit && error._tag === ARGUS_START_FAILED) return error.message;
    throw error;
  }
}

export function argusLines(summary: ArgusSummary): string[] {
  const { candidates, checked, included, mode, omitted, pending, blocked } = summary;
  if (!summary.used) return summary.warnings;
  const added =
    omitted === 0 ? `${included} added to the prompt` : `${included} added to the prompt, ${omitted} left out`;
  const answers = `${checked} checks answered, ${pending} without an answer, ${blocked} blocked`;
  const sent = summary.modelRequestsAllowed ? [SENT_NOTICE] : [];
  return [
    `argus (${mode}): ${candidates} candidates in the changed files, ${added}; ${answers}`,
    ...sent,
    ...summary.warnings,
  ];
}

function unavailable(input: ArgusEvidenceInput, problem: string): ArgusEvidence {
  if (!input.explicit) {
    return evidence(input.argus.mode, false, [], NO_COUNTS, [`argus gave no evidence: ${problem}`]);
  }
  throw new Exit(
    `argus was requested with --argus, but ${problem}`,
    "Fix review.argus in .ari/config.json, run the argus command yourself to see why it fails, or leave out --argus to review without it",
    FAILURE_EXIT_CODE,
    { tag: "ArgusUnavailable" },
  );
}

function evidence(
  mode: ArgusMode,
  used: boolean,
  candidates: ArgusCandidate[],
  counts: ArgusCounts,
  warnings: string[],
): ArgusEvidence {
  return { candidates, counts, mode, used, warnings };
}

function limitedFiles(changedFiles: readonly string[]): { files: string[]; warnings: string[] } {
  const usable = changedFiles.filter((file) => !file.includes("\n"));
  const files = usable.slice(0, MAX_ONLY_FILES);
  const left = usable.length - files.length;
  const warning = `argus was asked about the first ${files.length} changed files; ${left} more were left out`;
  return { files, warnings: left > 0 ? [warning] : [] };
}

function escapeGlob(path: string): string {
  return path.replace(GLOB_CHARACTERS, "\\$&");
}

function sameDirectory(left: string, right: string): boolean {
  try {
    return realpathSync(left) === realpathSync(right);
  } catch {
    return left === right;
  }
}

function modelNotice(limit: number): string {
  return `argus (mode run) may send the source of the changed files to its model endpoint, in at most ${limit} requests`;
}

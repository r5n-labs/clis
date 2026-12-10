import { realpathSync } from "node:fs";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import {
  type ArgusInvocation,
  type ArgusMode,
  type ArgusStep,
  argusArgv,
  argusSteps,
  type ReviewArgus,
} from "../../domain/review-argus";
import type { AriConfig } from "../../domain/types";
import { type ArgusOffer, readOffer } from "./argus-offer";
import { MAX_OUTPUT_BYTES, startArgus } from "./argus-process";
import type { ArgusSection } from "./argus-prompt";
import { type ArgusCandidate, type ArgusCounts, type ArgusReading, readArgusOutput, singleLine } from "./argus-report";
import { locateArgusConfig, requireQuietState } from "./argus-state";

export type ArgusEvidenceInput = {
  root: string;
  config: AriConfig;
  argus: ReviewArgus;
  base: string;
  changedFiles: readonly string[];
  explicit: boolean;
  verdictsExplicit?: boolean;
  notify?: (message: string) => void;
};
export type ArgusEvidence = {
  mode: ArgusMode;
  used: boolean;
  candidates: ArgusCandidate[];
  counts: ArgusCounts;
  warnings: string[];
  offer: ArgusOffer | null;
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
  verdicts?: ArgusVerdictSummary;
};
export type ArgusVerdictSummary = {
  snapshotId: string;
  offered: number;
  answered: number;
  sent: number;
  saved: number;
};
type Report = Extract<ArgusReading, { kind: "report" }>;

const MAX_ONLY_FILES = 500;
const MAX_PATH_CHARACTERS = 300;
const NO_COUNTS: ArgusCounts = { blocked: 0, checked: 0, pending: 0 };
const GLOB_CHARACTERS = /[\\*?[\]{}()!@+,#]/g;
const SENT_NOTICE = "argus (run) was allowed to send the source of the changed files to its model endpoint";
const SUCCESS = 0;
const BLOCKED = 1;

export async function collectArgusEvidence(input: ArgusEvidenceInput): Promise<ArgusEvidence> {
  const { argus, changedFiles, root } = input;
  const scoped = argus.mode === "run" || argus.verdicts === true;
  const only = scoped ? limitedFiles(changedFiles) : { files: [], warnings: [] };
  const nothingToAsk = scoped ? only.files.length === 0 : changedFiles.length === 0;
  if (nothingToAsk) return evidence(argus.mode, true, [], NO_COUNTS, []);
  const located = locateArgusConfig(root, argus.config);
  if (located.location === null) return unavailable(input, located.problem);
  await requireQuietState(root, located.location);
  const invocation = {
    base: input.base,
    configPath: located.location.configPath,
    only: only.files.map(escapeGlob).join("\n"),
  };
  if (argus.mode === "run") input.notify?.(modelNotice(argus.limit));
  const reading = await readSteps(input, invocation);
  if (typeof reading === "string") return unavailable(input, reading);
  const warnings = [...only.warnings, ...reading.skipped.map(skippedWarning)];
  if (argus.verdicts !== true) return evidence(argus.mode, true, reading.candidates, reading.counts, warnings);
  if (reading.snapshot === null) return unavailable(input, "argus report create saved no snapshot");
  const offered = readOffer(reading.snapshot, reading.candidates, located.location);
  if (typeof offered === "string") return unavailable(input, offered);
  return { ...evidence(argus.mode, true, offered.candidates, reading.counts, warnings), offer: offered.offer };
}

export function summarise(
  found: ArgusEvidence,
  section: ArgusSection | null,
  sending?: { verdicts: ArgusVerdictSummary; warnings: string[] },
): ArgusSummary {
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
    warnings: [...found.warnings, ...(sending?.warnings ?? [])],
    ...(sending === undefined ? {} : { verdicts: sending.verdicts }),
  };
}

async function readSteps(input: ArgusEvidenceInput, invocation: ArgusInvocation): Promise<Report | string> {
  let reading: Report | string = "argus was not asked anything";
  for (const step of argusSteps(input.argus).filter((candidate) => candidate !== "import")) {
    reading = await readStep(input, step, invocation);
    if (typeof reading === "string") return reading;
  }
  return reading;
}

async function readStep(
  input: ArgusEvidenceInput,
  step: ArgusStep,
  invocation: ArgusInvocation,
): Promise<Report | string> {
  const seconds = input.argus.timeoutSeconds ?? input.config.checkTimeoutSeconds;
  const started = await startArgus(input, step, argusArgv(input.argus, step, invocation), seconds);
  if (typeof started === "string") return started;
  if (started.timedOut) return `argus did not finish within ${seconds} seconds`;
  if (started.overflowed) return `argus printed more than ${MAX_OUTPUT_BYTES} bytes`;
  const reading = readArgusOutput(started.stdout, new Set(input.changedFiles));
  if (reading.kind === "failure") return `argus failed: ${reading.message}`;
  if (reading.kind === "invalid" || ![SUCCESS, BLOCKED].includes(started.exitCode)) {
    return `argus exited with ${started.exitCode} and did not print its JSON report`;
  }
  if (!sameDirectory(reading.root, input.root)) {
    return `its project root ${reading.root} is not the root of this repository`;
  }
  return reading;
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
    ...(summary.verdicts === undefined ? [] : [verdictLine(summary.verdicts)]),
    ...summary.warnings,
  ];
}

function verdictLine({ answered, offered, saved, sent }: ArgusVerdictSummary): string {
  return `argus verdicts: ${offered} candidates offered to the reviewer, ${answered} answered, ${sent} sent to argus, ${saved} saved`;
}

function unavailable(input: ArgusEvidenceInput, problem: string): ArgusEvidence {
  if (!input.explicit && input.verdictsExplicit !== true) {
    return evidence(input.argus.mode, false, [], NO_COUNTS, [`argus gave no evidence: ${problem}`]);
  }
  const flag = input.verdictsExplicit === true ? "--argus-verdicts" : "--argus";
  throw new Exit(
    `argus was requested with ${flag}, but ${problem}`,
    `Fix review.argus in .ari/config.json, run the argus command yourself to see why it fails, or leave out ${flag} to review without it`,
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
  return { candidates, counts, mode, offer: null, used, warnings };
}

function limitedFiles(changedFiles: readonly string[]): { files: string[]; warnings: string[] } {
  const usable = changedFiles.filter((file) => !file.includes("\n"));
  const files = usable.slice(0, MAX_ONLY_FILES);
  const left = usable.length - files.length;
  const warning = `argus was asked about the first ${files.length} changed files; ${left} more were left out`;
  return { files, warnings: left > 0 ? [warning] : [] };
}

function skippedWarning(path: string): string {
  return `argus could not parse ${singleLine(path, MAX_PATH_CHARACTERS)} and gave no leads for it`;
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

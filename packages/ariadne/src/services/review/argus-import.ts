import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { number, object, string } from "banditypes";
import { argusArgv } from "../../domain/review-argus";
import { onInterrupt } from "../interrupts";
import { VERDICTS_DIRECTORY_PREFIX } from "../temporary";
import type { CandidateAnswer } from "./argus-answers";
import type { ArgusOffer } from "./argus-offer";
import { type ArgusContext, startArgus } from "./argus-process";
import { singleLine } from "./argus-report";

export type ImportRequest = {
  context: ArgusContext;
  offer: ArgusOffer;
  answers: readonly CandidateAnswer[];
  base: string;
  model: string | null;
  seconds: number;
};
export type ImportOutcome = { sent: number; saved: number; warnings: string[] };

const FILE_NAME = "verdicts.json";
const FILE_MODE = 0o600;
const JSON_INDENT = 2;
const MAX_MESSAGE_CHARACTERS = 300;
const PREFIX = "argus verdicts: ";

const resultSchema = object({ imported: number() }).or(object({ error: object({ message: string() }) }));

export async function importAnswers(request: ImportRequest): Promise<ImportOutcome> {
  const { answers } = request;
  if (answers.length === 0) return { saved: 0, sent: 0, warnings: [] };
  const directory = mkdtempSync(join(tmpdir(), VERDICTS_DIRECTORY_PREFIX));
  const remove = (): void => rmSync(directory, { force: true, recursive: true });
  const release = onInterrupt(remove);
  try {
    const file = join(directory, FILE_NAME);
    writeFileSync(file, `${JSON.stringify(submission(request), null, JSON_INDENT)}\n`, { mode: FILE_MODE });
    return await runImport(request, file);
  } finally {
    remove();
    release();
  }
}

async function runImport(request: ImportRequest, file: string): Promise<ImportOutcome> {
  const { answers, base, context, offer, seconds } = request;
  const argv = argusArgv(context.argus, "import", { base, configPath: offer.configPath, file, only: null });
  const sent = answers.length;
  const started = await startArgus(context, "import", argv, seconds);
  if (typeof started === "string") return failed(sent, started);
  if (started.timedOut) return failed(sent, `argus did not finish importing within ${seconds} seconds`);
  const result = readResult(started.stdout);
  if (result === null) return failed(sent, `argus exited with ${started.exitCode} and did not print its JSON result`);
  if ("error" in result)
    return failed(sent, `argus rejected the verdicts: ${singleLine(result.error.message, MAX_MESSAGE_CHARACTERS)}`);
  const short = result.imported < sent ? [`${PREFIX}argus saved ${result.imported} of ${sent} verdicts`] : [];
  return { saved: result.imported, sent, warnings: short };
}

function submission({ answers, model, offer }: ImportRequest): object {
  const answered = new Map(answers.map((answer) => [answer.reviewId, answer]));
  return {
    snapshotId: offer.snapshotId,
    verdicts: offer.reviewIds.map((reviewId) => {
      const answer = answered.get(reviewId);
      return { evidence: [], rationale: answer?.rationale ?? "", reviewId, verdict: answer?.verdict ?? "" };
    }),
    version: 2,
    ...(model === null ? {} : { reviewer: { model, promptVersion: offer.promptVersion } }),
  };
}

function readResult(stdout: string): ReturnType<typeof resultSchema> | null {
  try {
    return resultSchema(JSON.parse(stdout));
  } catch {
    return null;
  }
}

function failed(sent: number, problem: string): ImportOutcome {
  return { saved: 0, sent, warnings: [`${PREFIX}${problem}; nothing was saved, and the review is not affected`] };
}

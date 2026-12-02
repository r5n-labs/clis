import { childPath, readEnum, readNonEmptyString, readObject, ValidationError } from "../../domain/validate";

export type ArgusVerdict = "confirmed" | "false_positive" | "deferred" | "uncertain";
export type CandidateAnswer = { reviewId: string; verdict: ArgusVerdict; rationale: string };
export type ReadAnswers = { answers: CandidateAnswer[]; warnings: string[] };

type Entry = CandidateAnswer & { id: string };

export const ANSWERS_KEY = "candidates";
export const ARGUS_VERDICTS: readonly ArgusVerdict[] = ["confirmed", "false_positive", "deferred", "uncertain"];

const ANSWER_KEYS = ["id", "verdict", "rationale"];
const WARNING_PREFIX = "argus verdicts: ";

export function readAnswers(value: unknown, offered: ReadonlyMap<string, string>): ReadAnswers {
  if (value === undefined) return { answers: [], warnings: [] };
  if (!Array.isArray(value)) return refused(`${ANSWERS_KEY} must be a list, so no answer was sent`);
  const warnings: string[] = [];
  const entries: Entry[] = [];
  for (const [index, item] of value.entries()) {
    try {
      entries.push(readEntry(item, childPath(ANSWERS_KEY, index), offered));
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      warnings.push(`${WARNING_PREFIX}${error.message}; dropped`);
    }
  }
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.id, (counts.get(entry.id) ?? 0) + 1);
  for (const [id, count] of counts) {
    if (count > 1)
      warnings.push(`${WARNING_PREFIX}candidate ${id} was answered more than once; none of its answers was sent`);
  }
  const answers = entries
    .filter((entry) => counts.get(entry.id) === 1)
    .map(({ rationale, reviewId, verdict }) => ({ rationale, reviewId, verdict }));
  return { answers, warnings };
}

function readEntry(value: unknown, path: string, offered: ReadonlyMap<string, string>): Entry {
  const raw = readObject(value, path, ANSWER_KEYS);
  const id = readNonEmptyString(raw.id, childPath(path, "id"));
  const reviewId = offered.get(id);
  if (reviewId === undefined)
    throw new ValidationError(`${path}.id ${JSON.stringify(id)} is not a candidate of this review`);
  return {
    id,
    rationale: readNonEmptyString(raw.rationale, childPath(path, "rationale")),
    reviewId,
    verdict: readEnum(ARGUS_VERDICTS, raw.verdict, childPath(path, "verdict")),
  };
}

function refused(message: string): ReadAnswers {
  return { answers: [], warnings: [`${WARNING_PREFIX}${message}`] };
}

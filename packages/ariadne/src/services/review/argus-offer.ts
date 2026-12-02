import { readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { array, object, string } from "banditypes";
import type { ArgusCandidate, ArgusSnapshot } from "./argus-report";
import type { ArgusLocation } from "./argus-state";

export type ArgusOffer = { snapshotId: string; configPath: string; promptVersion: string; reviewIds: string[] };
export type Offered = { offer: ArgusOffer; candidates: ArgusCandidate[] };

const REVIEWS_DIRECTORY = "reviews";
const MIN_ID_LENGTH = 8;
const REVIEW_ID = /^[a-f0-9]{64}$/;

const templateSchema = object({
  reviewer: object({ promptVersion: string() }),
  snapshotId: string(),
  verdicts: array(object({ reviewId: string() })),
});

export function readOffer(
  snapshot: ArgusSnapshot,
  candidates: readonly ArgusCandidate[],
  location: ArgusLocation,
): Offered | string {
  const reviews = join(location.stateDirectory, REVIEWS_DIRECTORY);
  let template: ReturnType<typeof templateSchema>;
  try {
    const path = realpathSync(snapshot.verdictFile);
    if (!path.startsWith(`${reviews}${sep}`))
      return `its verdict template ${snapshot.verdictFile} is not in ${reviews}`;
    template = templateSchema(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return `its verdict template ${snapshot.verdictFile} cannot be read`;
  }
  if (template.snapshotId !== snapshot.id) return "its verdict template belongs to another snapshot";
  const reviewIds = template.verdicts.map((entry) => entry.reviewId);
  const known = new Set(reviewIds.filter((id) => REVIEW_ID.test(id)));
  const open = candidates.filter((candidate) => known.has(candidate.reviewId));
  const length = idLength(open.map((candidate) => candidate.reviewId));
  return {
    candidates: open.map((candidate) => ({ ...candidate, id: candidate.reviewId.slice(0, length) })),
    offer: {
      configPath: location.configPath,
      promptVersion: template.reviewer.promptVersion,
      reviewIds,
      snapshotId: snapshot.id,
    },
  };
}

function idLength(ids: readonly string[]): number {
  const longest = Math.max(MIN_ID_LENGTH, ...ids.map((id) => id.length));
  for (let length = MIN_ID_LENGTH; length < longest; length += 1) {
    if (new Set(ids.map((id) => id.slice(0, length))).size === ids.length) return length;
  }
  return longest;
}

export function offeredIds(candidates: readonly ArgusCandidate[], included: number): Map<string, string> {
  return new Map(
    candidates
      .slice(0, included)
      .flatMap((candidate) => (candidate.id === undefined ? [] : [[candidate.id, candidate.reviewId]])),
  );
}

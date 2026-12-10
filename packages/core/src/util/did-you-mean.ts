import { distance } from "fastest-levenshtein";

const MIN_EDIT_LIMIT = 2;
const CHARACTERS_PER_EDIT = 3;
const MAX_MATCHES = 3;

type Match = { candidate: string; edits: number; index: number; prefix: boolean };

export function closeMatches(word: string, candidates: readonly string[]): string[] {
  if (word.length === 0) return [];
  const limit = Math.max(MIN_EDIT_LIMIT, Math.floor(word.length / CHARACTERS_PER_EDIT));
  return candidates
    .map(
      (candidate, index): Match => ({
        candidate,
        edits: distance(word, candidate),
        index,
        prefix: candidate.startsWith(word),
      }),
    )
    .filter((match) => match.prefix || match.edits <= limit)
    .sort((a, b) => Number(b.prefix) - Number(a.prefix) || a.edits - b.edits || a.index - b.index)
    .slice(0, MAX_MATCHES)
    .map((match) => match.candidate);
}

export function didYouMean(matches: readonly string[]): string {
  const quoted = matches.map((match) => `"${match}"`);
  const last = quoted.pop();
  if (last === undefined) return "";
  return `Did you mean ${quoted.length > 0 ? `${quoted.join(", ")} or ` : ""}${last}? `;
}

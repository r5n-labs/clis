/** What a person sees before choosing anything. `status` is one of the statuses in page.mjs. */
export const DEFAULT_FILTERS = { search: "", category: "", group: "", answer: "", status: "all", minConfidence: 0 };
export const DEFAULT_SORT = { key: "priority", direction: "asc" };
export const PAGE_SIZE = 50;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Whether a person still has to look at a check: a finding, a blocked check or one that lacks context. */
export function isReviewCandidate(item, questions, includeVerified = false) {
  const choice = item.evaluation?.answer.choice;
  const candidate =
    item.flagged ||
    item.status === "blocked" ||
    choice === "insufficient_context" ||
    item.initialEvaluation?.answer.choice === "insufficient_context" ||
    (!!choice && questions[item.definitionId]?.reviewQueues?.[choice] === "context");
  const verdict = item.verification?.verdict;
  const settled = !!verdict && verdict !== "uncertain";
  return candidate && (includeVerified || !settled);
}

/** The word in the status column: the verdict, that a person has to look, or what became of the check. */
export function statusLabel(item, needsReview) {
  if (item.verification) return label(item.verification.verdict);
  return needsReview ? "Needs review" : label(item.status);
}

/** The checks that match every filter, in the order of `sort`. */
export function selectResults(results, filters, sort, questions = {}) {
  const query = filters.search.trim().toLowerCase();
  const candidates = new Set(results.filter((item) => isReviewCandidate(item, questions)));
  return results
    .filter((item) => matches(item, filters, candidates) && (!query || searchedText(item, candidates).includes(query)))
    .sort(
      (left, right) =>
        compare(left, right, sort, candidates) ||
        collator.compare(left.path, right.path) ||
        left.line - right.line ||
        collator.compare(left.question, right.question),
    );
}

function matches(item, filters, candidates) {
  const answer = item.evaluation?.answer;
  if (filters.category && item.question !== filters.category) return false;
  if (filters.group && item.group !== filters.group) return false;
  if (filters.answer && answer?.choice !== filters.answer) return false;
  if (filters.minConfidence > 0 && !(answer?.confidence >= filters.minConfidence)) return false;
  if (filters.status === "all") return true;
  if (filters.status === "review") return candidates.has(item);
  if (filters.status === "flagged") return item.flagged;
  return item.status === filters.status;
}

/** What a search looks through: names as the report has them and as the page shows them. */
function searchedText(item, candidates) {
  const { path, target, question, group, status, reason, verification } = item;
  const choice = item.evaluation?.answer.choice;
  const shown = [question, group, status, choice, verification?.verdict].filter(Boolean).map(label);
  const saved = [path, target, question, group, status, choice, reason, verification?.verdict, verification?.rationale];
  return [...saved, ...shown, statusLabel(item, candidates.has(item))]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function compare(left, right, sort, candidates) {
  const [a, b] = [left.evaluation?.answer, right.evaluation?.answer];
  const direction = sort.direction === "asc" ? 1 : -1;
  if (sort.key === "priority")
    return (
      Number(candidates.has(right)) - Number(candidates.has(left)) ||
      Number(right.flagged) - Number(left.flagged) ||
      Number(right.status === "blocked") - Number(left.status === "blocked") ||
      (b?.confidence ?? 0) - (a?.confidence ?? 0)
    );
  if (sort.key === "confidence") {
    if (!a || !b) return Number(!a) - Number(!b);
    return (a.confidence - b.confidence) * direction;
  }
  if (sort.key === "answer") return collator.compare(a?.choice ?? "", b?.choice ?? "") * direction;
  if (sort.key === "status") {
    const [first, second] = [left, right].map((item) => statusLabel(item, candidates.has(item)));
    return collator.compare(first, second) * direction;
  }
  return collator.compare(left[sort.key], right[sort.key]) * direction;
}

/** The order after a click on the heading of the column `key`: the same column again turns it round. */
export function nextSort(sort, key) {
  return { key, direction: sort.key === key && sort.direction === "asc" ? "desc" : "asc" };
}

/** The rows of the page `wanted`, or of the last page when there are fewer. */
export function pageOf(results, wanted) {
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(wanted, pageCount - 1);
  const offset = page * PAGE_SIZE;
  return { page, pageCount, items: results.slice(offset, offset + PAGE_SIZE) };
}

/** The share that a person typed as a percentage. */
export function shareOf(percent) {
  return Math.max(0, Math.min(100, Number(percent) || 0)) / 100;
}

export function label(value) {
  const text = value.replaceAll(/[-_]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function confidence(value) {
  return value === undefined ? "—" : `${Math.round(value * 100)}%`;
}

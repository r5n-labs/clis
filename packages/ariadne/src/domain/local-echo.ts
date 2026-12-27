import { compareStrings } from "./compare";
import { EMAIL_PATTERN, INTERNAL_HOST_SUFFIXES, IPV4_PATTERN, ipv6Runs } from "./privacy-rules";
import { HIDDEN_LOCAL_ID, LOCAL_ID_PREFIX } from "./quote";
import type { KnowledgeEntry } from "./types";

export type EchoKind = "text" | "words" | "token";
export type EchoToken = "email" | "ip-address" | "host" | "url" | "key";
export type Span = { start: number; end: number };
export type LocalSource = Pick<KnowledgeEntry, "id" | "text">;
export type DistinctiveToken = { kind: EchoToken; value: string };
export type EchoMatch = { kind: EchoKind; token: EchoToken | null; span: Span };
export type LocalEcho = { entry: string; kind: EchoKind; token: EchoToken | null; matches: EchoMatch[] };
export type CitedId = { id: string; span: Span };
export type LocalIndex = {
  entries: readonly PreparedEntry[];
  ids: ReadonlySet<string>;
  runs: ReadonlyMap<string, readonly number[]>;
  held: ReadonlyMap<string, readonly number[]>;
};
export type LocalFindings = {
  text: string;
  folded: string;
  cited: readonly CitedId[];
  echoes: readonly LocalEcho[];
  copies: readonly string[];
};

type PreparedEntry = {
  id: string;
  digest: string;
  count: number;
  whole: string;
  heldBy: readonly number[];
  tokens: readonly DistinctiveToken[];
};
type EchoWord = { word: string; start: number; end: number };
type Candidate = {
  folded: string;
  lower: string;
  words: readonly EchoWord[];
  joined: string;
  padded: string;
  wordAt: ReadonlyMap<number, number>;
};
type Labelled = Span & { text: boolean };

export const HIDDEN_LOCAL_TEXT = "<local text>";
export const NO_OWN_SOURCE = -1;

const LOCAL_ECHO_MIN_CHARS = 24;
const LOCAL_RUN_MIN_WORDS = 8;
const LOCAL_RUN_MIN_CHARS = 40;
const KEY_MIN_CHARS = 20;
const EMAIL = new RegExp(EMAIL_PATTERN.source, "g");
const IPV4 = new RegExp(IPV4_PATTERN.source, "g");
const DIGEST_LENGTH = 12;
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
const WORD = /[\p{L}\p{N}]+/gu;
const WORD_SEPARATOR = " ";
const KEY_SEPARATOR = "\n";
const EXPLICIT_ID = /local:[0-9a-f]{12}(?:-\d+)?/g;
const HEX_DIGIT = /[0-9a-f]/;
const ID_SUFFIX = /^-\d+/;
const TOKEN_BEFORE = /[a-z0-9_%+-]/;
const TOKEN_AFTER = /[a-z0-9_-]/;
const ALPHANUMERIC = /[a-z0-9]/;
const LETTER = /[a-z]/;
const FULL_STOP = ".";
const HOST = /(?<![a-z0-9_.-])[a-z0-9_-]+(?:\.[a-z0-9_-]+)+(?![a-z0-9_-]|\.[a-z0-9])/g;
const HOST_WITH_PATH =
  /(?<![a-z0-9_.@/-])((?:[a-z0-9-]+\.)+[a-z]{2,})((?:\/[a-z0-9._~%!$&'*+,;=:@-]*[a-z0-9_~%$&*+=@-])+)/g;
const URL_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s<>"'`]+/g;
const TRAILING_PUNCTUATION = /[.,;:)\]]+$/;
const QUERY_OR_FRAGMENT = /[?#].*$/s;
const TRAILING_SLASHES = /\/+$/;
const HEX_RUN = /(?<![a-z0-9])[0-9a-f]{16,}(?![a-z0-9])/g;
const KEY_RUN = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{20,}/g;
const KEY_SEPARATORS = /[+/_-]/;
const DIGIT = /\d/;
const HEX_LETTER = /[a-f]/;
const UPPER = /[A-Z]/;
const LOWER = /[a-z]/;
const LAST_LABEL = /^[a-z]{2,}$/;
const DIGIT_OR_HYPHEN = /[\d-]/;
const SERVICE_LABEL = "_";
const WORLD_WIDE_WEB = "www.";
const AUTHORITY_START = "//";
const MEMBER_SUFFIX = ".local";
const MIN_PUBLIC_LABELS = 3;
const MIN_HOST_LABELS = 2;
const LOOPBACK_OCTET = "127";
const UNSPECIFIED_IPV4 = "0.0.0.0";
const IGNORED_IPV6: readonly string[] = ["::", "::1"];
const AUTHORITY_END = /[/?#]/;
const SCHEME_SEPARATOR = "://";
const ROOT_PATH = /^\/*$/;
const BRACKETED_LOOPBACK = "[::1]";
const USER_INFO = "@";
const PORT = /:\d+$/;
const FILE_EXTENSIONS: ReadonlySet<string> = new Set(
  "ts tsx js jsx mjs cjs mts cts json jsonc md mdx yml yaml toml lock txt sh py rs go rb css scss html svg png jpg gif".split(
    WORD_SEPARATOR,
  ),
);
const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set(
  "com net org edu gov io dev app cloud ai co me info biz xyz tech site online uk de fr nl eu us ca au pl ch se jp".split(
    WORD_SEPARATOR,
  ),
);
const CODE_RECEIVERS: ReadonlySet<string> = new Set(
  "this self super window document globalthis navigator ctx context config cfg settings options opts props state req res request response process module exports env user err error".split(
    WORD_SEPARATOR,
  ),
);
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"];
const RESERVED_TOP_LEVELS: ReadonlySet<string> = new Set(["example", "test", "invalid", "localhost"]);
const KIND_ORDER: readonly EchoKind[] = ["text", "words", "token"];

function folded(text: string): string {
  return text.normalize("NFKC").replace(IGNORABLE, "").normalize("NFKC");
}

export function distinctiveTokens(text: string): DistinctiveToken[] {
  const plain = folded(text);
  const lower = lowerKeepingLength(plain);
  const found = [
    ...[...lower.matchAll(EMAIL)].map((match): DistinctiveToken => ({ kind: "email", value: match[0] })),
    ...ipTokens(lower),
    ...urlTokens(lower),
    ...hostTokens(lower),
    ...[...lower.matchAll(HEX_RUN)]
      .filter(([run]) => DIGIT.test(run) && HEX_LETTER.test(run))
      .map(([run]): DistinctiveToken => ({ kind: "key", value: run })),
    ...keyTokens(plain),
  ];
  return uniqueBy(found, (token) => token.value);
}

export function localIndex(entries: readonly LocalSource[], committed: readonly string[]): LocalIndex {
  const sorted = [...entries].sort((left, right) => compareStrings(left.id, right.id));
  const words = sorted.map((entry) => wordsOf(entry.text));
  const runs = new Map<string, number[]>();
  words.forEach((list, position) => {
    for (const run of new Set(wordRuns(list).filter((long) => long.length >= LOCAL_RUN_MIN_CHARS))) {
      addTo(runs, run, position);
    }
  });
  const sources = committed.map(wordsOf);
  const texts = sources.map((list) => padded(list.join(WORD_SEPARATOR)));
  return {
    entries: sorted.map((entry, position) => prepare(entry, words[position] ?? [], texts)),
    held: heldRuns(sources, runs),
    ids: new Set(entries.map((entry) => entry.id)),
    runs,
  };
}

export function findLocal(text: string, index: LocalIndex, own = NO_OWN_SOURCE): LocalFindings {
  const candidate = analyse(text);
  return {
    cited: citations(candidate.lower, index),
    copies: copiesOf(candidate.joined, index, own),
    echoes: echoesIn(candidate, index, own),
    folded: candidate.folded,
    text,
  };
}

export function addedFindings(found: LocalFindings, before: LocalFindings): LocalFindings {
  const cited = new Set(before.cited.map((citation) => citation.id));
  const held = new Set(
    before.echoes.flatMap((echo) => echo.matches.map((match) => matchKey(before.folded, echo.entry, match))),
  );
  return {
    ...found,
    cited: found.cited.filter((citation) => !cited.has(citation.id)),
    copies: found.copies.filter((id) => !before.copies.includes(id)),
    echoes: found.echoes.flatMap((echo) => {
      const added = echoFrom(
        echo.entry,
        echo.matches.filter((match) => !held.has(matchKey(found.folded, echo.entry, match))),
      );
      return added === null ? [] : [added];
    }),
  };
}

export function citedLocalIds(text: string, index: LocalIndex): string[] {
  return uniqueIds(citations(lowerKeepingLength(folded(text)), index));
}

export function uniqueIds(cited: readonly CitedId[]): string[] {
  return [...new Set(cited.map((citation) => citation.id))];
}

export function localEchoes(text: string, index: LocalIndex, own = NO_OWN_SOURCE): LocalEcho[] {
  return echoesIn(analyse(text), index, own);
}

export function wholeCopies(text: string, index: LocalIndex, own = NO_OWN_SOURCE): string[] {
  return copiesOf(wordsOf(text).join(WORD_SEPARATOR), index, own);
}

export function redactLocal(text: string, index: LocalIndex): string {
  return redactFound(findLocal(text, index));
}

export function redactFound(found: LocalFindings): string {
  if (found.copies.length > 0) return HIDDEN_LOCAL_TEXT;
  const spans: Labelled[] = [
    ...found.cited.map(({ span }) => ({ ...span, text: false })),
    ...found.echoes.flatMap((echo) => echo.matches.map(({ span }) => ({ ...span, text: true }))),
  ];
  if (spans.length === 0) return found.text;
  return replaced(found.folded, merged(spans));
}

export function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function echoWords(text: string): EchoWord[] {
  return [...folded(text).matchAll(WORD)].map((match) => ({
    end: match.index + match[0].length,
    start: match.index,
    word: match[0].toLowerCase(),
  }));
}

function wordsOf(text: string): string[] {
  return echoWords(text).map((word) => word.word);
}

function wordRuns(words: readonly string[]): string[] {
  const runs: string[] = [];
  for (let start = 0; start + LOCAL_RUN_MIN_WORDS <= words.length; start++) {
    runs.push(words.slice(start, start + LOCAL_RUN_MIN_WORDS).join(WORD_SEPARATOR));
  }
  return runs;
}

function addTo(map: Map<string, number[]>, key: string, position: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [position]);
  else list.push(position);
}

function heldRuns(
  sources: readonly (readonly string[])[],
  wanted: ReadonlyMap<string, unknown>,
): Map<string, number[]> {
  const held = new Map<string, number[]>();
  if (wanted.size === 0) return held;
  sources.forEach((list, position) => {
    for (const run of new Set(wordRuns(list))) if (wanted.has(run)) addTo(held, run, position);
  });
  return held;
}

function heldElsewhere(holders: readonly number[] | undefined, own: number): boolean {
  return holders?.some((position) => position !== own) ?? false;
}

function prepare(entry: LocalSource, words: readonly string[], committed: readonly string[]): PreparedEntry {
  const whole = words.join(WORD_SEPARATOR);
  const needle = padded(whole);
  return {
    count: words.length,
    digest: entry.id.startsWith(LOCAL_ID_PREFIX)
      ? entry.id.slice(LOCAL_ID_PREFIX.length, LOCAL_ID_PREFIX.length + DIGEST_LENGTH)
      : "",
    heldBy: whole.length === 0 ? [] : committed.flatMap((text, position) => (text.includes(needle) ? [position] : [])),
    id: entry.id,
    tokens: distinctiveTokens(entry.text),
    whole,
  };
}

function analyse(text: string): Candidate {
  const plain = folded(text);
  const words = echoWords(plain);
  const wordAt = new Map<number, number>();
  let offset = 0;
  words.forEach((word, position) => {
    wordAt.set(offset, position);
    offset += word.word.length + WORD_SEPARATOR.length;
  });
  const joined = words.map((word) => word.word).join(WORD_SEPARATOR);
  return { folded: plain, joined, lower: lowerKeepingLength(plain), padded: padded(joined), wordAt, words };
}

function copiesOf(joined: string, index: LocalIndex, own: number): string[] {
  if (joined.length === 0) return [];
  return index.entries
    .filter((entry) => entry.whole === joined && !heldElsewhere(entry.heldBy, own))
    .map((entry) => entry.id);
}

function echoesIn(candidate: Candidate, index: LocalIndex, own: number): LocalEcho[] {
  const runs = runsIn(candidate, index, own);
  return index.entries.flatMap((entry, position) => {
    const echo = echoOf(candidate, entry, runs.get(position) ?? [], own);
    return echo === null ? [] : [echo];
  });
}

function runsIn(candidate: Candidate, index: LocalIndex, own: number): Map<number, Span[]> {
  const found = new Map<number, Span[]>();
  if (index.runs.size === 0) return found;
  wordRuns(candidate.words.map((word) => word.word)).forEach((run, first) => {
    if (heldElsewhere(index.held.get(run), own)) return;
    for (const position of index.runs.get(run) ?? []) {
      found.set(position, [...(found.get(position) ?? []), wordSpan(candidate, first, LOCAL_RUN_MIN_WORDS)]);
    }
  });
  return found;
}

function echoOf(candidate: Candidate, entry: PreparedEntry, words: readonly Span[], own: number): LocalEcho | null {
  const long = entry.whole.length >= LOCAL_ECHO_MIN_CHARS && !heldElsewhere(entry.heldBy, own);
  const text = long && entry.count <= candidate.words.length ? textSpans(candidate, entry) : [];
  return echoFrom(entry.id, [
    ...text.map((span): EchoMatch => ({ kind: "text", span, token: null })),
    ...words.map((span): EchoMatch => ({ kind: "words", span, token: null })),
    ...entry.tokens.flatMap((token) =>
      tokenSpans(candidate.lower, token).map((span): EchoMatch => ({ kind: "token", span, token: token.kind })),
    ),
  ]);
}

function echoFrom(entry: string, matches: readonly EchoMatch[]): LocalEcho | null {
  const kind = KIND_ORDER.find((name) => matches.some((match) => match.kind === name));
  if (kind === undefined) return null;
  const token = kind === "token" ? (matches.find((match) => match.token !== null)?.token ?? null) : null;
  return { entry, kind, matches: [...matches], token };
}

function matchKey(text: string, entry: string, match: EchoMatch): string {
  const content = wordsOf(text.slice(match.span.start, match.span.end)).join(WORD_SEPARATOR);
  return [entry, match.kind, match.token ?? "", content].join(KEY_SEPARATOR);
}

function textSpans(candidate: Candidate, entry: PreparedEntry): Span[] {
  const needle = padded(entry.whole);
  const spans: Span[] = [];
  for (let at = candidate.padded.indexOf(needle); at >= 0; at = candidate.padded.indexOf(needle, at + 1)) {
    const first = candidate.wordAt.get(at);
    if (first !== undefined) spans.push(wordSpan(candidate, first, entry.count));
  }
  return spans;
}

function wordSpan(candidate: Candidate, first: number, count: number): Span {
  return { end: candidate.words[first + count - 1]?.end ?? 0, start: candidate.words[first]?.start ?? 0 };
}

function tokenSpans(lower: string, token: DistinctiveToken): Span[] {
  const spans: Span[] = [];
  for (let at = lower.indexOf(token.value); at >= 0; at = lower.indexOf(token.value, at + 1)) {
    const end = at + token.value.length;
    if (tokenBoundary(lower, at, end, token.kind)) spans.push({ end, start: at });
  }
  return spans;
}

function tokenBoundary(lower: string, start: number, end: number, kind: EchoToken): boolean {
  const before = lower[start - 1] ?? "";
  const after = lower[end] ?? "";
  if (kind === "key") return !ALPHANUMERIC.test(before) && !ALPHANUMERIC.test(after);
  if (TOKEN_BEFORE.test(before) || TOKEN_AFTER.test(after)) return false;
  return !(after === FULL_STOP && ALPHANUMERIC.test(lower[end + 1] ?? ""));
}

function citations(lower: string, index: LocalIndex): CitedId[] {
  const explicit = [...lower.matchAll(EXPLICIT_ID)].map((match) => ({
    id: match[0],
    span: { end: match.index + match[0].length, start: match.index },
  }));
  const inside = (at: number): boolean => explicit.some(({ span }) => at >= span.start && at < span.end);
  const digests = [...new Set(index.entries.map((entry) => entry.digest))].filter((digest) => digest.length > 0);
  const bare = digests.flatMap((digest) => {
    const found: CitedId[] = [];
    for (let at = lower.indexOf(digest); at >= 0; at = lower.indexOf(digest, at + 1)) {
      const end = at + DIGEST_LENGTH;
      if (inside(at) || HEX_DIGIT.test(lower[at - 1] ?? "") || HEX_DIGIT.test(lower[end] ?? "")) continue;
      found.push(bareCitation(lower, digest, at, end, index));
    }
    return found;
  });
  return [...explicit, ...bare].sort((left, right) => left.span.start - right.span.start);
}

function bareCitation(lower: string, digest: string, start: number, end: number, index: LocalIndex): CitedId {
  const suffix = ID_SUFFIX.exec(lower.slice(end))?.[0] ?? "";
  const suffixed = `${LOCAL_ID_PREFIX}${digest}${suffix}`;
  if (suffix.length > 0 && index.ids.has(suffixed)) return { id: suffixed, span: { end: end + suffix.length, start } };
  const plain = `${LOCAL_ID_PREFIX}${digest}`;
  const id = index.ids.has(plain) ? plain : (index.entries.find((entry) => entry.digest === digest)?.id ?? plain);
  return { id, span: { end, start } };
}

function padded(run: string): string {
  return `${WORD_SEPARATOR}${run}${WORD_SEPARATOR}`;
}

function merged(spans: readonly Labelled[]): Labelled[] {
  const sorted = [...spans].sort((left, right) => left.start - right.start || right.end - left.end);
  const result: Labelled[] = [];
  for (const span of sorted) {
    const last = result.at(-1);
    if (last !== undefined && span.start < last.end) {
      result[result.length - 1] = {
        end: Math.max(last.end, span.end),
        start: last.start,
        text: last.text || span.text,
      };
      continue;
    }
    result.push(span);
  }
  return result;
}

function replaced(text: string, spans: readonly Labelled[]): string {
  let result = "";
  let at = 0;
  for (const span of spans) {
    result += `${text.slice(at, span.start)}${span.text ? HIDDEN_LOCAL_TEXT : HIDDEN_LOCAL_ID}`;
    at = span.end;
  }
  return `${result}${text.slice(at)}`;
}

function lowerKeepingLength(text: string): string {
  let result = "";
  for (const character of text) {
    const lowered = character.toLowerCase();
    result += lowered.length === character.length ? lowered : character;
  }
  return result;
}

function ipTokens(lower: string): DistinctiveToken[] {
  const v4 = [...lower.matchAll(IPV4)]
    .map(([address]) => address)
    .filter((address) => !address.startsWith(`${LOOPBACK_OCTET}.`) && address !== UNSPECIFIED_IPV4);
  const v6 = ipv6Runs(lower).filter((run) => !IGNORED_IPV6.includes(run));
  return [...v4, ...v6].map((value) => ({ kind: "ip-address", value }));
}

function keyTokens(plain: string): DistinctiveToken[] {
  return [...plain.matchAll(KEY_RUN)]
    .flatMap(([run]) => [run, ...run.split(KEY_SEPARATORS)])
    .filter((run) => run.length >= KEY_MIN_CHARS && UPPER.test(run) && LOWER.test(run) && DIGIT.test(run))
    .map((run) => ({ kind: "key", value: lowerKeepingLength(run) }));
}

function urlTokens(lower: string): DistinctiveToken[] {
  const urls = [...lower.matchAll(URL_TEXT)].flatMap(([raw]): DistinctiveToken[] => {
    const value = raw.replace(TRAILING_PUNCTUATION, "");
    const rest = value.slice(value.indexOf(SCHEME_SEPARATOR) + SCHEME_SEPARATOR.length);
    const cut = rest.search(AUTHORITY_END);
    const authority = cut < 0 ? rest : rest.slice(0, cut);
    const path = cut < 0 ? "" : rest.slice(cut);
    const address = authority.slice(authority.lastIndexOf(USER_INFO) + 1);
    const host = address.replace(PORT, "");
    const port = PORT.test(address);
    const more = authority.includes(USER_INFO) || port || !ROOT_PATH.test(path);
    if (!more || reservedHost(host) || loopback(host)) return [];
    const route = path.replace(QUERY_OR_FRAGMENT, "").replace(TRAILING_SLASHES, "");
    const whole: DistinctiveToken = { kind: "url", value };
    return port || route.length > 0 ? [whole, { kind: "url", value: `${withoutWww(address)}${route}` }] : [whole];
  });
  const paths = [...lower.matchAll(HOST_WITH_PATH)].flatMap((match): DistinctiveToken[] => {
    const host = match[1] ?? "";
    const path = match[2] ?? "";
    return pathHost(host, path) ? [{ kind: "url", value: `${withoutWww(host)}${path}` }] : [];
  });
  return [...urls, ...paths];
}

function pathHost(host: string, path: string): boolean {
  if (!hostShaped(host) || reservedHost(host) || memberChain(host)) return false;
  const labels = host.split(FULL_STOP);
  const suffix = PUBLIC_SUFFIXES.has(labels.at(-1) ?? "") || internalHost(host);
  return suffix || labels.some((label) => DIGIT_OR_HYPHEN.test(label)) || LETTER.test(path);
}

function withoutWww(address: string): string {
  const shorter = address.slice(WORLD_WIDE_WEB.length);
  return address.startsWith(WORLD_WIDE_WEB) && shorter.includes(FULL_STOP) ? shorter : address;
}

function hostTokens(lower: string): DistinctiveToken[] {
  return [...lower.matchAll(HOST)].flatMap((match): DistinctiveToken[] => {
    const labels = match[0].split(FULL_STOP);
    while (labels[0]?.startsWith(SERVICE_LABEL)) labels.shift();
    const host = labels.join(FULL_STOP);
    const located =
      lower.slice(Math.max(0, match.index - AUTHORITY_START.length), match.index) === AUTHORITY_START ||
      lower[match.index - 1] === USER_INFO;
    return distinctiveHost(host, located) ? [{ kind: "host", value: host }] : [];
  });
}

function distinctiveHost(host: string, located: boolean): boolean {
  if (!hostShaped(host) || reservedHost(host)) return false;
  if (!located && memberChain(host)) return false;
  if (internalHost(host)) return true;
  const labels = host.split(FULL_STOP);
  if (labels.length < MIN_PUBLIC_LABELS) return false;
  return labels.some((label) => DIGIT_OR_HYPHEN.test(label)) || PUBLIC_SUFFIXES.has(labels.at(-1) ?? "");
}

function memberChain(host: string): boolean {
  if (!CODE_RECEIVERS.has(host.split(FULL_STOP)[0] ?? "")) return false;
  return !internalHost(host) || host.endsWith(MEMBER_SUFFIX);
}

function internalHost(host: string): boolean {
  return INTERNAL_HOST_SUFFIXES.some((suffix) => host.endsWith(`${FULL_STOP}${suffix}`));
}

function hostShaped(host: string): boolean {
  const labels = host.split(FULL_STOP);
  const last = labels.at(-1) ?? "";
  return (
    labels.length >= MIN_HOST_LABELS &&
    labels.every((label) => label.length > 0 && !label.includes(SERVICE_LABEL)) &&
    LAST_LABEL.test(last) &&
    !FILE_EXTENSIONS.has(last)
  );
}

function reservedHost(host: string): boolean {
  const last = host.split(FULL_STOP).at(-1) ?? "";
  if (RESERVED_TOP_LEVELS.has(last)) return true;
  return RESERVED_DOMAINS.some((domain) => host === domain || host.endsWith(`${FULL_STOP}${domain}`));
}

function loopback(host: string): boolean {
  return host.startsWith(`${LOOPBACK_OCTET}.`) || host === UNSPECIFIED_IPV4 || host === BRACKETED_LOOPBACK;
}

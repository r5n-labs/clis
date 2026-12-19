import { matchesAny } from "./glob";

export const MAX_BRACE_ALTERNATIVES = 16;

export type ScopeSpecificity = 0 | 1 | 2 | 3;
export type ScopeRank = { tier: ScopeSpecificity; prefix: number };

type ClassSlash = "holds" | "matches" | "never";
type Token =
  | { kind: "char"; char: string; escaped: boolean; text: string }
  | { kind: "class"; slash: ClassSlash; text: string };
type Segment =
  | { kind: "globstar" }
  | { kind: "opaque" }
  | { kind: "literal"; value: string }
  | { kind: "pattern"; raw: string; prefix: string; suffix: string };
type Alternative = { text: string; segments: Segment[] };
type BraceGroup = { start: number; end: number; options: Token[][] };
type RankedAlternative = { text: string; rank: ScopeRank };

const LITERAL_PATH: ScopeSpecificity = 0;
const NARROW_GLOB: ScopeSpecificity = 1;
const BROAD_GLOB: ScopeSpecificity = 2;
const UNSCOPED: ScopeRank = { prefix: 0, tier: 3 };
const NARROW_PREFIX = 2;
const MAX_PARSED_GLOBS = 1024;
const ESCAPE = "\\";
const SEPARATOR = "/";
const GLOBSTAR = "**";
const STAR = "*";
const OPEN_BRACE = "{";
const CLOSE_BRACE = "}";
const COMMA = ",";
const OPEN_CLASS = "[";
const CLOSE_CLASS = "]";
const RANGE = "-";
const OPEN_GROUP = "(";
const CLOSE_GROUP = ")";
const SEGMENT_PARENT = "parent";
const NO_BRACES = "none";
const UNBALANCED = "unbalanced";
const NEGATIONS: ReadonlySet<string> = new Set(["!", "^"]);
const OPAQUE: ReadonlySet<string> = new Set([OPEN_GROUP, CLOSE_GROUP, "|"]);
const WILDCARDS: ReadonlySet<string> = new Set([STAR, "?", OPEN_CLASS, ...OPAQUE]);
const LITERAL_STOPS: ReadonlySet<string> = new Set([...WILDCARDS, "!", "@", "+"]);
const PLAIN_STOPS: ReadonlySet<string> = new Set([...LITERAL_STOPS, CLOSE_CLASS, OPEN_BRACE, CLOSE_BRACE, ESCAPE]);

const parsed = new Map<string, Alternative[] | null>();

export function globsMayOverlap(left: string, right: string): boolean {
  if (left === right || matchesAny(left, [right]) || matchesAny(right, [left])) return true;
  const lefts = alternativesOf(left);
  const rights = alternativesOf(right);
  if (lefts === null || rights === null) return true;
  return lefts.some((a) => rights.some((b) => segmentsMeet(a.segments, b.segments)));
}

export function scopeSpecificity(scope: readonly string[], taskScope: readonly string[]): ScopeRank {
  if (scope.length === 0) return UNSCOPED;
  const ranked = scope.flatMap(rankedAlternatives);
  const overlapping = ranked.filter(({ text }) => taskScope.some((task) => globsMayOverlap(text, task)));
  return bestRank(overlapping.length > 0 ? overlapping : ranked);
}

function rankedAlternatives(glob: string): RankedAlternative[] {
  const alternatives = alternativesOf(glob);
  if (alternatives === null) return [{ rank: { prefix: plainLeadingSegments(glob), tier: BROAD_GLOB }, text: glob }];
  return alternatives.map(({ segments, text }) => ({ rank: rankOf(segments), text }));
}

function rankOf(segments: readonly Segment[]): ScopeRank {
  const firstPattern = segments.findIndex((segment) => segment.kind !== "literal");
  if (firstPattern === -1) return { prefix: segments.length, tier: LITERAL_PATH };
  const globstar = segments.some((segment) => segment.kind === "globstar");
  const narrow = (firstPattern > 0 && !globstar) || firstPattern >= NARROW_PREFIX;
  return { prefix: firstPattern, tier: narrow ? NARROW_GLOB : BROAD_GLOB };
}

function bestRank(ranked: readonly RankedAlternative[]): ScopeRank {
  return ranked.reduce<ScopeRank>(
    (best, { rank }) => (rank.tier < best.tier || (rank.tier === best.tier && rank.prefix > best.prefix) ? rank : best),
    UNSCOPED,
  );
}

function plainLeadingSegments(glob: string): number {
  const segments = glob.split(SEPARATOR);
  const firstSpecial = segments.findIndex((segment) => [...segment].some((char) => PLAIN_STOPS.has(char)));
  return firstSpecial === -1 ? segments.length : firstSpecial;
}

function alternativesOf(glob: string): Alternative[] | null {
  const cached = parsed.get(glob);
  if (cached !== undefined) return cached;
  const result = parseAlternatives(glob);
  if (parsed.size >= MAX_PARSED_GLOBS) parsed.clear();
  parsed.set(glob, result);
  return result;
}

function parseAlternatives(glob: string): Alternative[] | null {
  const expanded = expandBraces(scan(glob));
  if (expanded === null) return null;
  const alternatives: Alternative[] = [];
  for (const tokens of expanded) {
    const parts = splitSegments(tokens);
    if (parts === null) return null;
    const segments = parts.map(parseSegment);
    if (joinsSegments(parts, segments)) return null;
    alternatives.push({ segments, text: textOf(tokens) });
  }
  return alternatives;
}

function joinsSegments(parts: readonly Token[][], segments: readonly Segment[]): boolean {
  const partial = parts.findIndex((tokens, index) => segments[index]?.kind !== "globstar" && hasStarPair(tokens));
  return partial !== -1 && segments.slice(partial + 1).some((segment) => segment.kind === "globstar");
}

function scan(glob: string): Token[] {
  const points = [...glob];
  const tokens: Token[] = [];
  for (let index = 0; index < points.length; index++) {
    const char = points[index] ?? "";
    const next = points[index + 1];
    if (char === ESCAPE && next !== undefined) {
      tokens.push({ char: next, escaped: true, kind: "char", text: `${char}${next}` });
      index++;
      continue;
    }
    const end = char === OPEN_CLASS ? classEnd(points, index) : -1;
    if (end === -1) {
      tokens.push({ char, escaped: false, kind: "char", text: char });
      continue;
    }
    tokens.push({
      kind: "class",
      slash: classSlash(points.slice(index + 1, end)),
      text: points.slice(index, end + 1).join(""),
    });
    index = end;
  }
  return tokens;
}

function classEnd(points: readonly string[], open: number): number {
  let index = open + 1;
  if (NEGATIONS.has(points[index] ?? "")) index++;
  if (points[index] === CLOSE_CLASS) index++;
  for (; index < points.length; index++) {
    if (points[index] === ESCAPE) index++;
    else if (points[index] === CLOSE_CLASS) return index;
  }
  return -1;
}

function classSlash(members: readonly string[]): ClassSlash {
  if (members.includes(SEPARATOR)) return "holds";
  if (NEGATIONS.has(members[0] ?? "")) return "matches";
  const atoms: { char: string; escaped: boolean }[] = [];
  for (let index = 0; index < members.length; index++) {
    const escaped = members[index] === ESCAPE && index + 1 < members.length;
    if (escaped) index++;
    atoms.push({ char: members[index] ?? "", escaped });
  }
  const spansSlash = atoms.some(({ char, escaped }, index) => {
    const low = atoms[index - 1];
    const high = atoms[index + 1];
    if (escaped || char !== RANGE || low === undefined || high === undefined) return false;
    return codePoint(low.char) <= codePoint(SEPARATOR) && codePoint(SEPARATOR) <= codePoint(high.char);
  });
  return spansSlash ? "matches" : "never";
}

function codePoint(char: string): number {
  return char.codePointAt(0) ?? 0;
}

function plainChar(token: Token | undefined): string | null {
  return token?.kind === "char" && !token.escaped ? token.char : null;
}

function isClassOrIn(token: Token, set: ReadonlySet<string>): boolean {
  return token.kind === "class" || set.has(plainChar(token) ?? "");
}

function expandBraces(tokens: Token[]): Token[][] | null {
  const done: Token[][] = [];
  let pending = [tokens];
  while (pending.length > 0) {
    const next: Token[][] = [];
    for (const alternative of pending) {
      const group = braceGroup(alternative);
      if (group === UNBALANCED) return null;
      if (group === NO_BRACES) {
        done.push(alternative);
        continue;
      }
      if (group.options.length > MAX_BRACE_ALTERNATIVES) return null;
      const head = alternative.slice(0, group.start);
      const tail = alternative.slice(group.end + 1);
      next.push(...group.options.map((option) => [...head, ...option, ...tail]));
    }
    if (done.length + next.length > MAX_BRACE_ALTERNATIVES) return null;
    pending = next;
  }
  return done;
}

function braceGroup(tokens: readonly Token[]): BraceGroup | typeof NO_BRACES | typeof UNBALANCED {
  const options: Token[][] = [];
  let start = -1;
  let optionStart = 0;
  let depth = 0;
  for (let index = 0; index < tokens.length; index++) {
    const char = plainChar(tokens[index]);
    if (char === OPEN_BRACE) {
      if (depth === 0) [start, optionStart] = [index, index + 1];
      depth++;
    }
    if (char === COMMA && depth === 1) {
      options.push(tokens.slice(optionStart, index));
      optionStart = index + 1;
    }
    if (char !== CLOSE_BRACE) continue;
    if (depth === 0) return UNBALANCED;
    depth--;
    if (depth > 0) continue;
    options.push(tokens.slice(optionStart, index));
    return { end: index, options, start };
  }
  return depth === 0 ? NO_BRACES : UNBALANCED;
}

function splitSegments(tokens: readonly Token[]): Token[][] | null {
  const segments: Token[][] = [[]];
  let groups = 0;
  for (const token of tokens) {
    if (token.kind === "class" && token.slash === "holds") return null;
    if (token.kind === "char" && token.escaped && token.char === SEPARATOR) return null;
    const char = plainChar(token);
    if (char === SEPARATOR) {
      if (groups > 0) return null;
      segments.push([]);
      continue;
    }
    if (char === OPEN_GROUP) groups++;
    if (char === CLOSE_GROUP && groups > 0) groups--;
    segments.at(-1)?.push(token);
  }
  return segments;
}

function parseSegment(tokens: readonly Token[]): Segment {
  const raw = textOf(tokens);
  const opaque = tokens.some((token) => OPAQUE.has(plainChar(token) ?? ""));
  if (raw === GLOBSTAR || crossesSegments(tokens, opaque)) return { kind: "globstar" };
  if (opaque) return { kind: "opaque" };
  if (!tokens.some((token) => isClassOrIn(token, WILDCARDS))) return { kind: "literal", value: literalText(tokens) };
  const suffix = literalRun([...tokens].reverse()).reverse();
  return { kind: "pattern", prefix: literalText(literalRun(tokens)), raw, suffix: literalText(suffix) };
}

function crossesSegments(tokens: readonly Token[], opaque: boolean): boolean {
  if (tokens.some((token) => token.kind === "class" && token.slash === "matches")) return true;
  return opaque && hasStarPair(tokens);
}

function hasStarPair(tokens: readonly Token[]): boolean {
  return tokens.some((token, index) => plainChar(token) === STAR && plainChar(tokens[index + 1]) === STAR);
}

function literalRun(tokens: readonly Token[]): Token[] {
  const stop = tokens.findIndex((token) => isClassOrIn(token, LITERAL_STOPS));
  return stop === -1 ? [...tokens] : tokens.slice(0, stop);
}

function textOf(tokens: readonly Token[]): string {
  return tokens.map((token) => token.text).join("");
}

function literalText(tokens: readonly Token[]): string {
  return tokens.map((token) => (token.kind === "char" ? token.char : token.text)).join("");
}

function segmentsMeet(left: readonly Segment[], right: readonly Segment[]): boolean {
  const known = new Map<number, boolean>();
  const width = right.length + 1;
  const meet = (i: number, j: number): boolean => {
    const key = i * width + j;
    const cached = known.get(key);
    if (cached !== undefined) return cached;
    const result = meetAt(i, j);
    known.set(key, result);
    return result;
  };
  const meetAt = (i: number, j: number): boolean => {
    const a = left[i];
    const b = right[j];
    if (a === undefined && b === undefined) return true;
    if (a?.kind === "globstar") return meet(i + 1, j) || (b !== undefined && meet(i, j + 1));
    if (b?.kind === "globstar") return meet(i, j + 1) || (a !== undefined && meet(i + 1, j));
    if (a === undefined || b === undefined) return false;
    return segmentMeets(a, b) && meet(i + 1, j + 1);
  };
  return meet(0, 0);
}

function segmentMeets(a: Segment, b: Segment): boolean {
  if (a.kind === "literal" && b.kind === "literal") return a.value === b.value;
  if (a.kind === "literal" && b.kind === "pattern") return literalMatches(a.value, b.raw);
  if (a.kind === "pattern" && b.kind === "literal") return literalMatches(b.value, a.raw);
  if (a.kind === "pattern" && b.kind === "pattern") {
    const prefixes = a.prefix.startsWith(b.prefix) || b.prefix.startsWith(a.prefix);
    return prefixes && (a.suffix.endsWith(b.suffix) || b.suffix.endsWith(a.suffix));
  }
  return true;
}

function literalMatches(value: string, pattern: string): boolean {
  return matchesAny(`${SEGMENT_PARENT}${SEPARATOR}${value}`, [`${SEGMENT_PARENT}${SEPARATOR}${pattern}`]);
}

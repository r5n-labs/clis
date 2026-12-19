import { type Finding, KEY_BLOCKS, KEY_ENDS, lineFindings, PRIVATE_KEY_LINE } from "./privacy-rules";

export type PrivacyFlagName = "email" | "ip-address" | "internal-host" | "token" | "home-path" | "phone";
export type PrivacyMode = "import" | "commit";
export type PrivacyFlag = { flag: PrivacyFlagName; line: number };

type Replacement = { start: number; end: number; flag: PrivacyFlagName; home: boolean };

const FLAG_ORDER: readonly PrivacyFlagName[] = ["email", "ip-address", "internal-host", "token", "home-path", "phone"];
const DESCRIPTIONS: Readonly<Record<PrivacyFlagName, string>> = {
  email: "an e-mail address",
  "home-path": "a home directory path",
  "internal-host": "an internal host name",
  "ip-address": "an IP address",
  phone: "a phone number",
  token: "a token or secret",
};
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
const LINE_BREAK = "\n";
const HOME = "~";
const REDACTED_KEY = "<redacted token>";
const BASE64_CHAR = /[A-Za-z0-9+/=]/;
const ESCAPED_BREAK = /[nr]/;
const BACKSLASH = "\\";
const SPACE = /[ \t]/;
const NUMBER_RUN = /\d+(?:[.:,]\d+)*/g;
const NUMBER_MARK = "0";
const SPACES = /\s+/g;
const MIN_KEY_BODY_CHARS = 16;
const MAX_REDACTION_PASSES = 4;

export function scanPrivacy(text: string, mode: PrivacyMode = "import"): PrivacyFlag[] {
  return text.split(LINE_BREAK).flatMap((raw, index) => {
    const line = mode === "commit" ? foldedLine(raw) : raw;
    return FLAG_ORDER.filter((flag) => lineFindings(line, mode, flag).length > 0).map((flag) => ({
      flag,
      line: index + 1,
    }));
  });
}

export function describeFlag(flag: PrivacyFlagName): string {
  return DESCRIPTIONS[flag];
}

export function isFlagDescription(text: string): boolean {
  return FLAG_ORDER.some((flag) => DESCRIPTIONS[flag] === text);
}

export function foldedLine(text: string): string {
  return text.normalize("NFKC").replace(IGNORABLE, "");
}

export function redactPrivate(text: string): string {
  let current = withoutKeyBlocks(text);
  for (let pass = 0; pass < MAX_REDACTION_PASSES; pass++) {
    const next = current.split(LINE_BREAK).map(redactedLine).join(LINE_BREAK);
    if (next === current) return next;
    current = next;
  }
  return current;
}

function withoutKeyBlocks(text: string): string {
  if (!PRIVATE_KEY_LINE.test(text)) return text;
  const kept: string[] = [];
  for (const line of text.replace(KEY_BLOCKS, REDACTED_KEY).split(LINE_BREAK)) {
    const ends = [...line.matchAll(KEY_ENDS)];
    const first = ends[0];
    if (first !== undefined) dropKeyBody(kept, prefixShape(line.slice(0, keyBodyStart(line, first.index, 0))));
    kept.push(first === undefined ? line : withoutEndedBodies(line, ends));
  }
  return kept.join(LINE_BREAK);
}

function withoutEndedBodies(line: string, ends: readonly RegExpExecArray[]): string {
  const pieces: string[] = [];
  let kept = 0;
  for (const end of ends) {
    pieces.push(line.slice(kept, keyBodyStart(line, end.index, kept)), REDACTED_KEY);
    kept = end.index + end[0].length;
  }
  pieces.push(line.slice(kept));
  return pieces.join("");
}

function keyBodyStart(line: string, end: number, floor: number): number {
  let start = base64RunStart(line, end, floor);
  let first = start === end;
  for (;;) {
    let gap = start;
    while (gap > floor && SPACE.test(line.charAt(gap - 1))) gap--;
    if (gap === start) return start;
    const chunk = base64RunStart(line, gap, floor);
    if (!isBodyChunk(line, chunk, gap, floor, first)) return start;
    start = chunk;
    first = false;
  }
}

function isBodyChunk(line: string, start: number, end: number, floor: number, first: boolean): boolean {
  if (end - start >= MIN_KEY_BODY_CHARS) return true;
  const field = start === floor || SPACE.test(line.charAt(start - 1));
  return start < end && field && (first || start === floor);
}

function base64RunStart(line: string, end: number, floor: number): number {
  let start = end;
  while (start > floor) {
    const char = line.charAt(start - 1);
    const escaped = char === BACKSLASH && start < end && ESCAPED_BREAK.test(line.charAt(start));
    if (!BASE64_CHAR.test(char) && !escaped) return start;
    start--;
  }
  return start;
}

function dropKeyBody(kept: string[], shape: string): void {
  let adjacent = true;
  for (let line = kept.at(-1); line !== undefined && isKeyBodyLine(line, shape, adjacent); line = kept.at(-1)) {
    kept.pop();
    adjacent = false;
  }
}

function isKeyBodyLine(raw: string, shape: string, adjacent: boolean): boolean {
  const line = raw.trimEnd();
  const start = base64RunStart(line, line.length, 0);
  const body = line.length - start;
  if (body === 0 || (!adjacent && body < MIN_KEY_BODY_CHARS)) return false;
  const lead = line.slice(0, start);
  return lead.trim().length === 0 || prefixShape(lead) === shape;
}

function prefixShape(prefix: string): string {
  return prefix.replace(NUMBER_RUN, NUMBER_MARK).replace(SPACES, " ");
}

function redactedLine(raw: string): string {
  const line = foldedLine(raw);
  const found = FLAG_ORDER.flatMap((flag) => lineFindings(line, "commit", flag));
  if (found.length === 0) return raw;
  const pieces: string[] = [];
  let kept = 0;
  for (const { end, flag, home, start } of merged(found)) {
    pieces.push(line.slice(kept, start), home ? HOME : `<redacted ${flag}>`);
    kept = end;
  }
  pieces.push(line.slice(kept));
  return pieces.join("");
}

function merged(found: readonly Finding[]): Replacement[] {
  const sorted = [...found].sort((left, right) => left.start - right.start || right.end - left.end);
  const result: Replacement[] = [];
  for (const next of sorted) {
    const last = result.at(-1);
    if (last === undefined || next.start >= last.end) {
      result.push({ ...next });
      continue;
    }
    last.end = Math.max(last.end, next.end);
    last.home = last.home && next.home;
  }
  return result;
}

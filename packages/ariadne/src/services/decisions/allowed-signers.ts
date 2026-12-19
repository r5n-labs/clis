import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { fileAt } from "../task-history";
import { keyFingerprint, parsePublicKey } from "./public-key";
import { DECISION_NAMESPACE } from "./sign";

export type SignerLine = { principals: string; options: string; keyType: string; key: string };
export type KeyWindow = { line: number; from: number | null; until: number | null };
export type KeyListing = { listed: true } | { listed: false; window: KeyWindow | null };

type SignerOptions = {
  certAuthority: boolean;
  namespaces: string | null;
  from: number | null;
  until: number | null;
  zoned: boolean;
};
type ValuedOption = "namespaces" | "valid-after" | "valid-before";
type ReadOption = { option: { name: ValuedOption; value: string } | "cert-authority" | null; rest: string };
type Field = { value: string; rest: string };

const COMMENT = "#";
const OPTION_SEPARATOR = ",";
const OPTION_VALUE = "=";
const CERT_AUTHORITY = "cert-authority";
const VALUED_OPTIONS: readonly ValuedOption[] = ["namespaces", "valid-after", "valid-before"];
const QUOTE = '"';
const ESCAPE = "\\";
const FIELD_SEPARATORS: ReadonlySet<string> = new Set([" ", "\t"]);
const LINE_EDGES = /^[ \t]+|[ \t\r]+$/g;
const PRINCIPALS_END = /[ \t\r"]/;
const PRINCIPALS_GAP = /^[ \t\r]+/;
const KEY_GAP = /^[ \t]+/;
const LINE_BREAK = /\r?\n/;
const PATTERN_SEPARATOR = ",";
const NEGATION = "!";
const WILDCARDS: Record<string, string> = { "*": ".*", "?": "." };
const SPECIAL = /[.+^${}()|[\]\\]/g;
const SIGNER_TIME = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?(?:z|utc)?$/i;
const ZONE_SUFFIX = /(?:z|utc)$/i;
const MONTHS = 12;
const DAYS = 31;
const LAST_HOUR = 23;
const LAST_MINUTE = 59;
const LAST_SECOND = 60;
const MS_PER_SECOND = 1000;
const SHOWN_TIME_LENGTH = 19;

export function workingSigners(root: string): string | null {
  const path = join(root, ALLOWED_SIGNERS_PATH);
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf8") : null;
}

export function signersAt(root: string, commit: string): Promise<string | null> {
  return fileAt(root, commit, ALLOWED_SIGNERS_PATH);
}

export function parseSignerLine(line: string): SignerLine | null {
  const text = signerText(line);
  if (!isEntry(text)) return null;
  const principals = principalsField(text);
  if (principals === null) return null;
  const bare = parsePublicKey(principals.rest);
  if (bare !== null) return { ...bare, options: "", principals: principals.value };
  const options = optionsField(principals.rest);
  const optioned = options === null ? null : parsePublicKey(options.rest);
  if (options === null || optioned === null) return null;
  return { ...optioned, options: options.value, principals: principals.value };
}

export function keyListing(text: string, principal: string, publicKey: string, now: number): KeyListing {
  const wanted = parsePublicKey(publicKey);
  if (wanted === null) return { listed: false, window: null };
  const seconds = Math.floor(now / MS_PER_SECOND);
  let window: KeyWindow | null = null;
  for (const [index, line] of text.split(LINE_BREAK).entries()) {
    const read = readableLine(line);
    if (read === null || read.options.certAuthority) continue;
    const { options, parsed } = read;
    if (parsed.keyType !== wanted.keyType || parsed.key !== wanted.key) continue;
    if (!principalMatches(parsed.principals, principal)) continue;
    if (options.namespaces !== null && !principalMatches(options.namespaces, DECISION_NAMESPACE)) continue;
    const early = options.from !== null && seconds < options.from;
    const late = options.until !== null && seconds > options.until;
    if (!early && !late) return { listed: true };
    window ??= { from: options.from, line: index + 1, until: options.until };
  }
  return { listed: false, window };
}

export function windowText({ from, until }: Pick<KeyWindow, "from" | "until">): string {
  const start = from === null ? [] : [`from ${shownTime(from)}`];
  const end = until === null ? [] : [`until ${shownTime(until)}`];
  return ["only", ...start, ...end].join(" ");
}

export function unreadableLine(text: string): number | null {
  for (const [index, line] of text.split(LINE_BREAK).entries()) {
    const entry = signerText(line);
    if (!isEntry(entry)) continue;
    const read = readableLine(entry);
    if (read === null || read.options.zoned) return index + 1;
  }
  return null;
}

export function listsPrincipal(text: string, principal: string): boolean {
  return signerLines(text).some((line) => {
    const parsed = parseSignerLine(line);
    return parsed !== null && principalMatches(parsed.principals, principal);
  });
}

export function signerChanges(before: string | null, after: string | null): string[] {
  const old = signerLines(before ?? "");
  const now = signerLines(after ?? "");
  const added = now.filter((line) => !old.includes(line)).map((line) => described("added", line));
  const removed = old.filter((line) => !now.includes(line)).map((line) => described("removed", line));
  return [...added, ...removed];
}

function described(change: "added" | "removed", line: string): string {
  const parsed = parseSignerLine(line);
  if (parsed === null) return `${change} an unreadable line: ${line}`;
  const fingerprint = keyFingerprint(`${parsed.keyType} ${parsed.key}`);
  const options = parsed.options.length === 0 ? "" : ` with ${parsed.options}`;
  return `${change} ${parsed.principals} ${parsed.keyType} ${fingerprint}${options}`;
}

function signerLines(text: string): string[] {
  return text.split(LINE_BREAK).map(signerText).filter(isEntry);
}

function signerText(line: string): string {
  return line.replace(LINE_EDGES, "");
}

function isEntry(text: string): boolean {
  return text.length > 0 && !text.startsWith(COMMENT);
}

function principalsField(text: string): Field | null {
  const end = text.search(PRINCIPALS_END);
  if (end < 0) return null;
  if (text[end] !== QUOTE) return { rest: text.slice(end).replace(PRINCIPALS_GAP, ""), value: text.slice(0, end) };
  const close = text.indexOf(QUOTE, end + QUOTE.length);
  if (close < 0) return null;
  const value = `${text.slice(0, end)}${text.slice(end + QUOTE.length, close)}`;
  return { rest: text.slice(close + QUOTE.length).replace(PRINCIPALS_GAP, ""), value };
}

function optionsField(text: string): Field | null {
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index] ?? "";
    if (!quoted && FIELD_SEPARATORS.has(character)) {
      return { rest: text.slice(index + character.length).replace(KEY_GAP, ""), value: text.slice(0, index) };
    }
    if (character === ESCAPE && text[index + 1] === QUOTE) index++;
    else if (character === QUOTE) quoted = !quoted;
  }
  return null;
}

function readableLine(line: string): { parsed: SignerLine; options: SignerOptions } | null {
  const parsed = parseSignerLine(line);
  const options = parsed === null ? null : signerOptions(parsed.options);
  return parsed === null || options === null ? null : { options, parsed };
}

function signerOptions(text: string): SignerOptions | null {
  const values = new Map<ValuedOption, string>();
  let certAuthority = false;
  let rest = text;
  while (rest.length > 0) {
    const read = readOption(rest);
    if (read === null) return null;
    if (read.option === CERT_AUTHORITY) certAuthority = true;
    else if (read.option !== null) {
      if (values.has(read.option.name)) return null;
      values.set(read.option.name, read.option.value);
    }
    if (read.rest.length === 0) break;
    if (!read.rest.startsWith(OPTION_SEPARATOR) || read.rest.length === OPTION_SEPARATOR.length) return null;
    rest = read.rest.slice(OPTION_SEPARATOR.length);
  }
  const after = values.get("valid-after");
  const before = values.get("valid-before");
  const from = after === undefined ? null : signerTime(after);
  const until = before === undefined ? null : signerTime(before);
  if ((after !== undefined && from === null) || (before !== undefined && until === null)) return null;
  if (from !== null && until !== null && until <= from) return null;
  const zoned = [after, before].some((value) => value !== undefined && ZONE_SUFFIX.test(value));
  return { certAuthority, from, namespaces: values.get("namespaces") ?? null, until, zoned };
}

function readOption(text: string): ReadOption | null {
  const lower = text.toLowerCase();
  if (lower.startsWith(CERT_AUTHORITY)) return { option: CERT_AUTHORITY, rest: text.slice(CERT_AUTHORITY.length) };
  const name = VALUED_OPTIONS.find((candidate) => lower.startsWith(`${candidate}${OPTION_VALUE}`));
  if (name === undefined) return { option: null, rest: text };
  const quoted = dequoted(text.slice(name.length + OPTION_VALUE.length));
  return quoted === null ? null : { option: { name, value: quoted.value }, rest: quoted.rest };
}

function dequoted(text: string): { value: string; rest: string } | null {
  if (!text.startsWith(QUOTE)) return null;
  let value = "";
  for (let index = QUOTE.length; index < text.length; index++) {
    const character = text[index] ?? "";
    if (character === QUOTE) return { rest: text.slice(index + QUOTE.length), value };
    const escaped = character === ESCAPE && text[index + 1] === QUOTE;
    if (escaped) index++;
    value += escaped ? QUOTE : character;
  }
  return null;
}

function signerTime(text: string): number | null {
  const match = SIGNER_TIME.exec(text);
  if (match === null) return null;
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  if (month < 1 || month > MONTHS || day < 1 || day > DAYS) return null;
  if (hour > LAST_HOUR || minute > LAST_MINUTE || second > LAST_SECOND) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second);
  const seconds = date.getTime() / MS_PER_SECOND;
  return seconds > 0 ? seconds : null;
}

function shownTime(seconds: number): string {
  return `${new Date(seconds * MS_PER_SECOND).toISOString().slice(0, SHOWN_TIME_LENGTH).replace("T", " ")} UTC`;
}

function principalMatches(patterns: string, principal: string): boolean {
  let matched = false;
  for (const pattern of patterns.split(PATTERN_SEPARATOR)) {
    const negated = pattern.startsWith(NEGATION);
    if (!patternMatches(negated ? pattern.slice(NEGATION.length) : pattern, principal)) continue;
    if (negated) return false;
    matched = true;
  }
  return matched;
}

function patternMatches(pattern: string, principal: string): boolean {
  const source = [...pattern].map((character) => WILDCARDS[character] ?? character.replace(SPECIAL, "\\$&")).join("");
  return new RegExp(`^${source}$`).test(principal);
}

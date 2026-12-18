import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { fileAt } from "../task-history";
import { keyFingerprint, parsePublicKey } from "./public-key";

export type SignerLine = { principals: string; options: string; keyType: string; key: string };

const COMMENT = "#";
const QUOTE = '"';
const WHITESPACE = /\s/;
const LINE_BREAK = /\r?\n/;
const PATTERN_SEPARATOR = ",";
const NEGATION = "!";
const WILDCARDS: Record<string, string> = { "*": ".*", "?": "." };
const SPECIAL = /[.+^${}()|[\]\\]/g;

export function workingSigners(root: string): string | null {
  const path = join(root, ALLOWED_SIGNERS_PATH);
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf8") : null;
}

export function signersAt(root: string, commit: string): Promise<string | null> {
  return fileAt(root, commit, ALLOWED_SIGNERS_PATH);
}

export function parseSignerLine(line: string): SignerLine | null {
  const text = line.trim();
  if (text.length === 0 || text.startsWith(COMMENT)) return null;
  const [principals, first, ...rest] = tokens(text);
  if (principals === undefined || first === undefined) return null;
  const bare = parsePublicKey([first, ...rest].join(" "));
  if (bare !== null) return { ...bare, options: "", principals: unquoted(principals) };
  const optioned = parsePublicKey(rest.join(" "));
  return optioned === null ? null : { ...optioned, options: first, principals: unquoted(principals) };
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
  return text
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(COMMENT));
}

function tokens(text: string): string[] {
  const found: string[] = [];
  let current = "";
  let quoted = false;
  for (const character of text) {
    if (character === QUOTE) quoted = !quoted;
    if (!quoted && WHITESPACE.test(character)) {
      if (current.length > 0) found.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  if (current.length > 0) found.push(current);
  return found;
}

function unquoted(text: string): string {
  return text.startsWith(QUOTE) && text.endsWith(QUOTE) && text.length > 1 ? text.slice(1, -1) : text;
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

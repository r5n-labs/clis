export type FlowScan = { end: number; problem: string | null };

type Collection = { keys: Set<string> | null; key: string | null; inKey: boolean };
type Token = { kind: "space" | "quoted" | "open" | "close" | "comma" | "colon" | "special" | "plain"; text: string };

export const UNREADABLE_KEY = 'writes a key with a tag, an anchor, an alias, a "?" or a collection; use plain keys';

const QUOTED = /"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/sy;
const PLAIN = /(?:[^,[\]{}:#\n]|:(?![ \t\n,[\]{}]|$)|(?<![ \t\n])#)+/sy;
const SPACE = /(?:[ \t\n]|(?<=[ \t\n])#[^\n]*)+/sy;
const SPECIAL = /[&!*][^\s,[\]{}]*|\?(?=[ \t\n])/sy;
const COLON_END = /[ \t\n,[\]{}]/;

export function duplicateKey(name: string): string {
  return `defines "${name}" twice`;
}

export function quotedToken(text: string, start: number): string | null {
  return matchAt(QUOTED, text, start);
}

export function unquoted(token: string): string {
  return String(Bun.YAML.parse(token));
}

export function scanFlow(text: string, start: number): FlowScan {
  const stack: Collection[] = [];
  let position = start;
  let afterJson = false;
  while (position < text.length) {
    const token = tokenAt(text, position, afterJson);
    position += token.text.length;
    if (token.kind === "space") continue;
    const problem = apply(token, stack);
    if (problem !== null) return { end: position, problem };
    if (stack.length === 0) return { end: position, problem: null };
    afterJson = token.kind === "quoted" || token.kind === "close";
  }
  return { end: position, problem: null };
}

function apply(token: Token, stack: Collection[]): string | null {
  const current = stack.at(-1);
  const atKey = current?.keys != null && current.inKey;
  switch (token.kind) {
    case "open": {
      if (atKey) return UNREADABLE_KEY;
      const keys = token.text === "{" ? new Set<string>() : null;
      stack.push({ inKey: keys !== null, key: null, keys });
      return null;
    }
    case "close":
      stack.pop();
      return atKey ? define(current) : null;
    case "comma": {
      const problem = atKey ? define(current) : null;
      if (current !== undefined) Object.assign(current, { inKey: current.keys !== null, key: null });
      return problem;
    }
    case "colon":
      if (!atKey) return null;
      current.inKey = false;
      return define(current);
    case "special":
      return atKey ? UNREADABLE_KEY : null;
    case "quoted":
    case "plain":
      if (atKey) current.key = token.kind === "quoted" ? unquoted(token.text) : token.text.trim();
      return null;
    case "space":
      return null;
  }
}

function define(collection: Collection): string | null {
  const { key, keys } = collection;
  if (key === null || keys === null) return null;
  if (keys.has(key)) return duplicateKey(key);
  keys.add(key);
  return null;
}

function tokenAt(text: string, start: number, afterJson: boolean): Token {
  const char = text[start] ?? "";
  if (char === "{" || char === "[") return { kind: "open", text: char };
  if (char === "}" || char === "]") return { kind: "close", text: char };
  if (char === ",") return { kind: "comma", text: char };
  if (char === ":" && (afterJson || COLON_END.test(text[start + 1] ?? " "))) return { kind: "colon", text: char };
  const space = matchAt(SPACE, text, start);
  if (space !== null) return { kind: "space", text: space };
  const quoted = quotedToken(text, start);
  if (quoted !== null) return { kind: "quoted", text: quoted };
  const special = matchAt(SPECIAL, text, start);
  if (special !== null) return { kind: "special", text: special };
  return { kind: "plain", text: matchAt(PLAIN, text, start) ?? char };
}

function matchAt(pattern: RegExp, text: string, start: number): string | null {
  pattern.lastIndex = start;
  return pattern.exec(text)?.[0] ?? null;
}

import { duplicateKey, quotedToken, scanFlow, UNREADABLE_KEY, unquoted } from "./yaml-flow";

type Scope = { column: number; keys: Set<string> };
type Key = { name: string; value: string };
type Node = { kind: "block" | "text" | "flow"; text: string };

const DOCUMENT_MARKER = /^(?:---|\.\.\.)(?=[ \t]|$)/;
const BLOCK_LINE = /^( *)((?:-(?: +|$))*)(.*)$/s;
const PROPERTIES = /^(?:[&!][^ \t]*(?:[ \t]+|$))+/;
const COMMENT = /^#/;
const FLOW_START = /^[{[]/;
const EXPLICIT_KEY = /^\?(?:[ \t]|$)/;
const ALIAS_KEY = /^\*.*:(?:[ \t]|$)/s;
const QUOTED_KEY_END = /^[ \t]*:(?:[ \t]+|$)/;
const PLAIN_KEY = /^([^\s|>%@`"'&*!#,[\]{}](?:(?![ \t]#).)*?)[ \t]*:(?:[ \t]+(.*))?$/s;
const NO_COLUMN = -1;

export function keyProblem(yaml: string): string | null {
  const scopes: Scope[] = [];
  let textColumn: number | null = null;
  let consumed = 0;
  let offset = 0;
  for (const raw of yaml.split("\n")) {
    const start = offset;
    offset += raw.length + 1;
    if (start < consumed) continue;
    const marker = raw.match(DOCUMENT_MARKER)?.[0];
    if (marker !== undefined) {
      scopes.length = 0;
      textColumn = null;
    }
    const line = marker === undefined ? raw : raw.replace(marker, " ".repeat(marker.length));
    const [, indent = "", dashes = "", content = ""] = line.match(BLOCK_LINE) ?? [];
    if (textColumn !== null && indent.length > textColumn) continue;
    if (dashes === "" && isBlank(content)) continue;

    const column = indent.length + dashes.length;
    closeScopes(scopes, dashes === "" ? column : indent.length);
    const key = keyOf(content);
    if (key === UNREADABLE_KEY) return key;
    if (key !== null) {
      const { keys } = scopeAt(scopes, column);
      if (keys.has(key.name)) return duplicateKey(key.name);
      keys.add(key.name);
    }
    const node = nodeOf(key === null ? content : key.value);
    const parent = dashes === "" ? (scopes.at(-1)?.column ?? NO_COLUMN) : line.lastIndexOf("-", column - 1);
    textColumn = node.kind === "text" ? (key === null ? parent : column) : null;
    if (node.kind !== "flow") continue;
    const flow = scanFlow(yaml, start + line.length - node.text.length);
    if (flow.problem !== null) return flow.problem;
    consumed = flow.end;
    if (key === null && QUOTED_KEY_END.test(yaml.slice(flow.end, offset).trimEnd())) return UNREADABLE_KEY;
  }
  return null;
}

function keyOf(content: string): Key | typeof UNREADABLE_KEY | null {
  if (EXPLICIT_KEY.test(content) || ALIAS_KEY.test(content)) return UNREADABLE_KEY;
  const rest = content.replace(PROPERTIES, "");
  const key = plainOrQuotedKey(rest);
  return key !== null && rest !== content ? UNREADABLE_KEY : key;
}

function plainOrQuotedKey(content: string): Key | null {
  const quoted = quotedToken(content, 0);
  if (quoted === null) {
    const [, name, value = ""] = content.match(PLAIN_KEY) ?? [];
    return name === undefined ? null : { name, value };
  }
  const end = content.slice(quoted.length).match(QUOTED_KEY_END)?.[0];
  return end === undefined ? null : { name: unquoted(quoted), value: content.slice(quoted.length + end.length) };
}

function nodeOf(content: string): Node {
  const text = content.replace(PROPERTIES, "");
  if (isBlank(text)) return { kind: "block", text };
  return { kind: FLOW_START.test(text) ? "flow" : "text", text };
}

function isBlank(content: string): boolean {
  return content.trim() === "" || COMMENT.test(content);
}

function closeScopes(scopes: Scope[], column: number): void {
  while ((scopes.at(-1)?.column ?? NO_COLUMN) > column) scopes.pop();
}

function scopeAt(scopes: Scope[], column: number): Scope {
  const last = scopes.at(-1);
  if (last?.column === column) return last;
  const opened: Scope = { column, keys: new Set() };
  scopes.push(opened);
  return opened;
}

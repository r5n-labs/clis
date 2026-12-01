import { isDeepStrictEqual } from "node:util";

type Container = Record<string, unknown>;
type JsonEntry = { key: string; start: number; end: number; node: JsonNode };
type JsonNode = { start: number; end: number; value: unknown; entries: JsonEntry[] };

const TOKEN = /"(?:[^"\\]|\\.)*"|[^\s{}[\],:]+|[{}[\],:]/g;
const COMMENT_OR_STRING = /"(?:[^"\\\n]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g;
const NOT_LINE_BREAK = /[^\r\n]/g;
const LAST_INDENT = /(?:^|\n)([\t ]*)[^\n]*$/;
const LINE_END = /^[\t ]*\r?\n/;
const FIRST_INDENT = /^[\t ]+(?=\S)/m;
const DEFAULT_INDENT = "  ";
const COMMA = ",";

export function withoutComments(text: string): string {
  return text.replace(COMMENT_OR_STRING, (match) =>
    match.startsWith('"') ? match : match.replace(NOT_LINE_BREAK, " "),
  );
}

export function editJson(text: string, value: object): string {
  const unit = FIRST_INDENT.exec(text)?.[0] ?? DEFAULT_INDENT;
  const lineBreak = text.includes("\r\n") ? "\r\n" : "\n";

  const render = (node: JsonNode, updated: unknown): string => {
    const original = text.slice(node.start, node.end);
    if (isDeepStrictEqual(node.value, updated)) return original;
    const outer = lineBreak + (LAST_INDENT.exec(text.slice(0, node.start))?.[1] ?? "");
    const formatted = (item: unknown, indent: string): string =>
      JSON.stringify(item, null, unit).replaceAll("\n", indent);
    if (!isContainer(node.value) || !isContainer(updated) || Array.isArray(node.value) !== Array.isArray(updated)) {
      return formatted(updated, outer);
    }
    const kept = keptEntries(node, updated);
    const parts: string[] = [];
    let comments = "";
    let cursor = node.start + 1;
    const gap = (end: number): string => {
      const between = text.slice(cursor, end);
      return comments + (comments.length === 0 || LINE_END.test(between) ? "" : lineBreak) + between;
    };
    for (const entry of node.entries) {
      const before = gap(entry.start);
      const key = kept.get(entry);
      comments = "";
      if (key !== undefined) {
        const edited = render(entry.node, updated[key]);
        parts.push(before + text.slice(entry.start, entry.node.start) + edited + text.slice(entry.node.end, entry.end));
      } else if (before.trim().length > 0) comments = before.trimEnd();
      cursor = text[entry.end] === COMMA ? entry.end + 1 : entry.end;
    }
    const used = new Set(kept.values());
    const inner = outer + unit;
    const added = Object.keys(updated)
      .filter((key) => !used.has(key))
      .map((key) => {
        const name = Array.isArray(updated) ? "" : `${JSON.stringify(key)}: `;
        return inner + name + formatted(updated[key], inner);
      });
    const tail = gap(node.end - 1);
    const note = tail.trimEnd();
    const ending = added.length === 0 ? tail.slice(note.length) : outer;
    const comma = parts.length > 0 && added.length > 0 ? COMMA : "";
    return original[0] + parts.join(COMMA) + comma + note + added.join(COMMA) + ending + original.at(-1);
  };
  const root = parseLayout(withoutComments(text));
  return text.slice(0, root.start) + render(root, JSON.parse(JSON.stringify(value))) + text.slice(root.end);
}

function keptEntries({ entries }: JsonNode, updated: Container): Map<JsonEntry, string> {
  const shrinks = Array.isArray(updated) && updated.length < entries.length;
  const kept = new Map<JsonEntry, string>();
  for (const entry of entries) {
    const key = shrinks ? String(kept.size) : entry.key;
    const matches = !shrinks || isDeepStrictEqual(entry.node.value, updated[key]);
    if (matches && Object.hasOwn(updated, key)) kept.set(entry, key);
  }
  return kept;
}

function isContainer(value: unknown): value is Container {
  return typeof value === "object" && value !== null;
}

function parseLayout(plain: string): JsonNode {
  const tokens = [...plain.matchAll(TOKEN)];
  let next = 0;

  const take = (): RegExpExecArray => {
    const token = tokens[next];
    if (token === undefined) throw new Error("Unexpected end of JSON");
    next += 1;
    return token;
  };

  const parseNode = (): JsonNode => {
    const start = take();
    const opens = start[0];
    if (opens !== "{" && opens !== "[") {
      return { end: start.index + opens.length, entries: [], start: start.index, value: JSON.parse(opens) };
    }
    const closing = opens === "{" ? "}" : "]";
    const entries: JsonEntry[] = [];
    while (tokens[next] !== undefined && tokens[next]?.[0] !== closing) {
      const entryStart = tokens[next]?.index ?? 0;
      const key: string = opens === "{" ? JSON.parse(take()[0]) : String(entries.length);
      if (opens === "{") take();
      const node = parseNode();
      const comma = tokens[next]?.[0] === COMMA ? take().index : node.end;
      entries.push({ end: comma, key, node, start: entryStart });
    }
    const end = take().index + 1;
    return { end, entries, start: start.index, value: JSON.parse(plain.slice(start.index, end)) };
  };

  return parseNode();
}

import type { Node } from "web-tree-sitter";
import { lowerBound } from "../../syntax/node-index";

type Range = Readonly<{ start: number; end: number }>;
type ArgumentList = Range & Readonly<{ node: Node }>;
type Excerpt = Readonly<{ text: string; settled: boolean }>;
type Excerpts = Readonly<{ head(range: Range): string; tail(range: Range): string }>;

const MAX_CHARACTERS = 120;
const HEAD_CHARACTERS = 80;
const ELLIPSIS = "…";
const TAIL_CHARACTERS = MAX_CHARACTERS - HEAD_CHARACTERS - ELLIPSIS.length;
const WINDOW_FACTOR = 4;
const WINDOW = MAX_CHARACTERS * WINDOW_FACTOR;
const SETTLED_CHARACTERS = MAX_CHARACTERS + "?.".length;
const LINE_BREAK = /[\r\n]/;
const MEMBER_LINE_BREAKS = /\s*[\r\n]\s*(?=\??\.)/g;
const LINE_BREAKS = /\s*[\r\n]\s*/g;
const SPLIT_AT_END = /[\uD800-\uDBFF]$/;
const SPLIT_AT_START = /^[\uDC00-\uDFFF]/;

export function expressionLabels(source: string, calls: readonly Node[]): (node: Node) => string {
  const excerpts = elidedExcerpts(source, calls);
  return (node) => {
    const range = { start: node.startIndex, end: node.endIndex };
    const text = source.slice(range.start, range.end);
    if (text.length <= MAX_CHARACTERS && !LINE_BREAK.test(text)) return text;
    const label = excerpts.head(range);
    if (label.length <= MAX_CHARACTERS) return label;
    const head = label.slice(0, HEAD_CHARACTERS).replace(SPLIT_AT_END, "");
    const tail = excerpts.tail(range).slice(-TAIL_CHARACTERS).replace(SPLIT_AT_START, "");
    return `${head}${ELLIPSIS}${tail}`;
  };
}

function elidedExcerpts(source: string, calls: readonly Node[]): Excerpts {
  const lists = calls.flatMap((call): ArgumentList[] => {
    const node = call.childForFieldName("arguments");
    return node ? [{ node, start: node.startIndex, end: node.endIndex }] : [];
  });
  const byStart = lists.toSorted((a, b) => a.start - b.start);
  const byEnd = lists.toSorted((a, b) => a.end - b.end);

  const elided = ({ node, start, end }: ArgumentList) =>
    `${source.charAt(start)}${node.namedChildCount ? ELLIPSIS : ""}${source.charAt(end - 1)}`;

  const forwards = (range: Range, length: number): Excerpt => {
    let text = "";
    let at = range.start;
    while (at < range.end && text.length < length) {
      const next = byStart[lowerBound(byStart, (entry) => entry.start, at)];
      const list = next && next.start < range.end ? next : undefined;
      const stop = Math.min(list?.start ?? range.end, at + length);
      text += source.slice(at, stop);
      at = stop;
      if (list?.start !== at) continue;
      text += elided(list);
      at = list.end;
    }
    return { text, settled: at === range.end };
  };

  const backwards = (range: Range, length: number): Excerpt => {
    let text = "";
    let at = range.end;
    while (at > range.start && text.length < length) {
      const previous = byEnd[lowerBound(byEnd, (entry) => entry.end, at + 1) - 1];
      const list = previous && previous.start > range.start ? previous : undefined;
      const stop = Math.max(list?.end ?? range.start, at - length);
      text = source.slice(stop, at) + text;
      at = stop;
      if (list?.end !== at) continue;
      text = elided(list) + text;
      at = list.start;
    }
    return { text, settled: at === range.start };
  };

  return {
    head: (range) =>
      widening((length) => {
        const { text, settled } = forwards(range, length);
        const line = singleLine(text.trimEnd());
        return { text: line, settled: settled || line.length > SETTLED_CHARACTERS };
      }),
    tail: (range) =>
      widening((length) => {
        const { text, settled } = backwards(range, length);
        const line = singleLine(text.trimStart());
        return { text: line, settled: settled || line.length >= TAIL_CHARACTERS };
      }),
  };
}

function widening(read: (length: number) => Excerpt): string {
  for (let length = WINDOW; ; length *= WINDOW_FACTOR) {
    const { text, settled } = read(length);
    if (settled) return text;
  }
}

function singleLine(text: string): string {
  return text.replace(MEMBER_LINE_BREAKS, "").replace(LINE_BREAKS, " ");
}

import type { Node } from "web-tree-sitter";
import { ONE_BASED_LINE } from "../../constants";
import { type IndexedNode, nodeGroups } from "../../syntax/node-index";
import { siblingIndex } from "../../syntax/sibling-index";
import { STRING_NODES, stringValue } from "./string-literals";

const ANNOTATION = "annotation";
const COMMENT = "comment";
const SCRIPT_ANNOTATION = /^@(?:tool|icon|static_unload)\b/;
const RESOURCE_PREFIX = "res://";

export type NodeFacts = Readonly<{ comments: string[]; strings: string[]; references: string[]; calls: string[] }>;
export type LeadingContext = { start: Node; comments: string[] };
export type SourceLayout = Readonly<{
  lines(start: number, end: number): string;
  leadingContext(node: Node, parent?: Node | null): LeadingContext;
  declarationSource(node: Node, parent?: Node | null): string;
  facts(node: Node): NodeFacts;
  identifiers(node: Node): string[];
}>;

export function memberAnnotation(node: Node | undefined): boolean {
  return node?.type === ANNOTATION && !SCRIPT_ANNOTATION.test(node.text);
}

export function sourceLayout(source: string, root: Node): SourceLayout {
  const lines = source.split("\n");
  const groups = nodeGroups(root, {
    comments: [COMMENT],
    strings: STRING_NODES,
    identifiers: ["identifier"],
    calls: ["call"],
  });
  const text = memoised((entry: IndexedNode) => source.slice(entry.start, entry.end));
  const string = memoised((entry: IndexedNode) => stringValue(entry.node));
  const callee = memoised((entry: IndexedNode) => entry.node.namedChildren[0]?.text ?? "");
  const identifiers = (node: Node) => groups.identifiers.within(node).map(text);
  const siblings = siblingIndex();
  const known = new Map<number, NodeFacts>();
  const annotated = (node: Node, parent?: Node | null) => {
    const { nodes, index } = siblings.named(node, parent);
    let first = index;
    while (first > 0 && memberAnnotation(nodes[first - 1])) first--;
    return { nodes, first, index, start: nodes[first] ?? node };
  };
  return {
    lines: (start, end) => lines.slice(start, end).join("\n"),
    leadingContext(node, parent) {
      const { nodes, first, start } = annotated(node, parent);
      const comments: string[] = [];
      for (let cursor = first - 1; nodes[cursor]?.type === COMMENT && !trailing(nodes, cursor); cursor--)
        comments.push(nodes[cursor]?.text ?? "");
      return { start, comments: comments.reverse() };
    },
    declarationSource(node, parent) {
      const { nodes, first, index, start } = annotated(node, parent);
      const leading: string[] = [];
      let startRow = start.startPosition.row;
      for (let cursor = first - 1; cursor >= 0; cursor--) {
        const previous = nodes[cursor];
        if (
          previous?.type !== COMMENT ||
          previous.endPosition.row + ONE_BASED_LINE !== startRow ||
          trailing(nodes, cursor)
        )
          break;
        leading.push(previous.text);
        startRow = previous.startPosition.row;
      }
      const annotations = nodes.slice(first, index).map((entry) => entry.text);
      return [...leading.reverse(), ...annotations, node.text.trimEnd()].join("\n");
    },
    facts(node) {
      const cached = known.get(node.id);
      if (cached) return cached;
      const strings = [...new Set(groups.strings.within(node).map(string))];
      const facts: NodeFacts = {
        comments: groups.comments.within(node).map(text),
        strings,
        references: [...new Set([...identifiers(node), ...strings.filter((item) => item.startsWith(RESOURCE_PREFIX))])],
        calls: [...new Set(groups.calls.within(node).map(callee).filter(Boolean))],
      };
      known.set(node.id, facts);
      return facts;
    },
    identifiers,
  };
}

function memoised<T>(read: (entry: IndexedNode) => T): (entry: IndexedNode) => T {
  const known = new Map<IndexedNode, T>();
  return (entry) => {
    const cached = known.get(entry);
    if (cached !== undefined) return cached;
    const value = read(entry);
    known.set(entry, value);
    return value;
  };
}

function trailing(nodes: readonly Node[], index: number): boolean {
  const comment = nodes[index];
  const previous = nodes[index - 1];
  return !!comment && !!previous && previous.type !== COMMENT && previous.endPosition.row === comment.startPosition.row;
}

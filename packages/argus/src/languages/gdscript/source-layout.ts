import type { Node } from "web-tree-sitter";
import { ONE_BASED_LINE } from "../../constants";
import { siblingIndex } from "../../syntax/sibling-index";
import { stringLiterals } from "./string-literals";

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
}>;

export function memberAnnotation(node: Node | undefined): boolean {
  return node?.type === ANNOTATION && !SCRIPT_ANNOTATION.test(node.text);
}

export function sourceLayout(source: string): SourceLayout {
  const lines = source.split("\n");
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
      const strings = stringLiterals(node);
      const facts: NodeFacts = {
        comments: node.descendantsOfType(COMMENT).map((comment) => comment.text),
        strings,
        references: [
          ...new Set([
            ...node.descendantsOfType("identifier").map((item) => item.text),
            ...strings.filter((item) => item.startsWith(RESOURCE_PREFIX)),
          ]),
        ],
        calls: [
          ...new Set(
            node
              .descendantsOfType("call")
              .map((call) => call.namedChildren[0]?.text)
              .filter((name): name is string => Boolean(name)),
          ),
        ],
      };
      known.set(node.id, facts);
      return facts;
    },
  };
}

function trailing(nodes: readonly Node[], index: number): boolean {
  const comment = nodes[index];
  const previous = nodes[index - 1];
  return !!comment && !!previous && previous.type !== COMMENT && previous.endPosition.row === comment.startPosition.row;
}

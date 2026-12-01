import type { Node } from "web-tree-sitter";
import { type SiblingPosition, siblingIndex } from "../../syntax/sibling-index";

const SKIPPED_BEFORE_COMMENT = new Set(["comment", "empty_statement"]);
const SEPARATORS = new Set([",", ";", "empty_statement"]);

export type CommentIndex = Readonly<{
  decorators(node: Node): Node[];
  leadingComments(node: Node): string;
  trailingComments(node: Node): Node[];
}>;

export function commentIndex(): CommentIndex {
  const siblings = siblingIndex();
  return {
    decorators(node) {
      const { nodes, index } = siblings.named(node);
      let first = index;
      while (first > 0 && nodes[first - 1]?.type === "decorator") first--;
      return nodes.slice(first, index);
    },
    leadingComments(node) {
      const { nodes, index } = siblings.named(node);
      let cursor = index - 1;
      const run: Node[] = [];
      for (let entry = nodes[cursor]; entry?.type === "comment"; entry = nodes[--cursor]) run.push(entry);
      while (cursor >= 0 && SKIPPED_BEFORE_COMMENT.has(nodes[cursor]?.type ?? "")) cursor--;
      const previous = nodes[cursor] ?? null;
      const comments: string[] = [];
      for (const comment of run) {
        if (trails(comment, previous, node)) break;
        comments.push(comment.text);
      }
      return comments.reverse().join("\n");
    },
    trailingComments(node) {
      const parent = node.parent;
      const { nodes, index } = siblings.all(node, parent);
      const row = node.endPosition.row;
      const comments: Node[] = [];
      let following: Node | null | undefined;
      for (let cursor = index + 1; cursor < nodes.length; cursor++) {
        const next = nodes[cursor];
        if (!next || SEPARATORS.has(next.type)) continue;
        if (next.type !== "comment" || next.startPosition.row !== row) break;
        if (next.text.startsWith("/*")) {
          if (following === undefined) following = nextCode(siblings.named(next, parent));
          if (!trails(next, node, following)) break;
        }
        comments.push(next);
      }
      return comments;
    },
  };
}

function nextCode({ nodes, index }: SiblingPosition): Node | null {
  let cursor = index + 1;
  while (nodes[cursor]?.type === "comment") cursor++;
  return nodes[cursor] ?? null;
}

function trails(comment: Node, previous: Node | null, next: Node | null): boolean {
  if (comment.text.startsWith("/*") && next?.startPosition.row === comment.endPosition.row) return false;
  return previous?.endPosition.row === comment.startPosition.row;
}

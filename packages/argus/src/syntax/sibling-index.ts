import type { Node } from "web-tree-sitter";

export type SiblingPosition = Readonly<{ nodes: readonly Node[]; index: number }>;
export type SiblingIndex = Readonly<{
  named(node: Node, parent?: Node | null): SiblingPosition;
  all(node: Node, parent?: Node | null): SiblingPosition;
}>;

type Siblings = Readonly<{ nodes: readonly Node[]; positions: ReadonlyMap<number, number> }>;

const DETACHED: SiblingPosition = { nodes: [], index: 0 };

export function siblingIndex(): SiblingIndex {
  const named = new Map<number, Siblings>();
  const all = new Map<number, Siblings>();
  const position = (
    cache: Map<number, Siblings>,
    node: Node,
    parent: Node | null,
    children: (parent: Node) => Node[],
  ): SiblingPosition => {
    if (!parent) return DETACHED;
    let siblings = cache.get(parent.id);
    if (!siblings) {
      const nodes = children(parent);
      siblings = { nodes, positions: new Map(nodes.map((child, index) => [child.id, index])) };
      cache.set(parent.id, siblings);
    }
    const index = siblings.positions.get(node.id);
    return index === undefined ? DETACHED : { nodes: siblings.nodes, index };
  };
  return {
    named: (node, parent = node.parent) => position(named, node, parent, (owner) => owner.namedChildren),
    all: (node, parent = node.parent) => position(all, node, parent, (owner) => owner.children),
  };
}

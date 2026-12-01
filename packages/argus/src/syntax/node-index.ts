import type { Node } from "web-tree-sitter";

export type IndexedNode = Readonly<{ node: Node; type: string; start: number; end: number }>;
export type NodeGroup = Readonly<{ entries: readonly IndexedNode[]; within(node: Node): readonly IndexedNode[] }>;

const BISECT = 2;

export function nodeGroups<Name extends string>(
  root: Node,
  types: Readonly<Record<Name, readonly string[]>>,
): Readonly<Record<Name, NodeGroup>> {
  const groups = new Map<string, Name>();
  const entries = new Map<Name, IndexedNode[]>();
  for (const name of Object.keys(types) as Name[]) {
    entries.set(name, []);
    for (const type of types[name]) groups.set(type, name);
  }
  for (const node of root.descendantsOfType([...groups.keys()])) {
    const { type } = node;
    const name = groups.get(type);
    if (name) entries.get(name)?.push({ node, type, start: node.startIndex, end: node.endIndex });
  }
  return Object.fromEntries([...entries].map(([name, group]) => [name, nodeGroup(group)] as const)) as Record<
    Name,
    NodeGroup
  >;
}

function nodeGroup(entries: readonly IndexedNode[]): NodeGroup {
  return {
    entries,
    within(node) {
      const { startIndex: start, endIndex: end } = node;
      let first = lowerBound(entries, startOf, start);
      while (entries[first]?.start === start && (entries[first]?.end ?? end) > end) first++;
      return entries.slice(first, Math.max(first, lowerBound(entries, startOf, end)));
    },
  };
}

function startOf(entry: IndexedNode): number {
  return entry.start;
}

export function lowerBound<T>(entries: readonly T[], position: (entry: T) => number, value: number): number {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = Math.floor((low + high) / BISECT);
    const entry = entries[middle];
    if (entry !== undefined && position(entry) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

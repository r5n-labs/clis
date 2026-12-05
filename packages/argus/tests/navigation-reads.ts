import { Node } from "web-tree-sitter";

const NAVIGATION = ["parent", "previousSibling", "previousNamedSibling", "nextSibling", "nextNamedSibling"] as const;

export async function countingNavigation<T>(work: () => Promise<T>): Promise<{ result: T; calls: number }> {
  const originals = NAVIGATION.map((name) => [name, Object.getOwnPropertyDescriptor(Node.prototype, name)] as const);
  let calls = 0;
  for (const [name, descriptor] of originals) {
    const read = descriptor?.get;
    if (!read) throw new Error(`Missing ${name} accessor`);
    Object.defineProperty(Node.prototype, name, {
      ...descriptor,
      get() {
        calls++;
        return read.call(this);
      },
    });
  }
  try {
    return { result: await work(), calls };
  } finally {
    for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(Node.prototype, name, descriptor);
  }
}

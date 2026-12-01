import { expect, test } from "bun:test";
import type { Node } from "web-tree-sitter";
import { typescriptParser } from "../../src/languages/typescript/parser";
import { nodeGroups } from "../../src/syntax/node-index";

const SOURCE = `// leading
export const value = call(first, second.third(), \`text \${nested(inner)}\`); // trailing
function outer(input: string) {
  // inside
  return input ? call(input) : new Thing(() => call(call(input)));
}
call();`;
const GROUPS = {
  comments: ["comment"],
  calls: ["call_expression", "new_expression"],
  names: ["identifier", "type_identifier", "property_identifier"],
  strings: ["template_string"],
};

function every(node: Node): Node[] {
  return [node, ...node.children.flatMap(every)];
}

test("indexed groups list the same nodes as a search below every node of the tree", async () => {
  const parser = await typescriptParser("sample.ts");
  const compared = parser.read("sample.ts", SOURCE, (root) => {
    const groups = nodeGroups(root, GROUPS);
    const nodes = every(root).filter((node) => node.endIndex > node.startIndex);
    for (const node of nodes)
      for (const name of Object.keys(GROUPS) as (keyof typeof GROUPS)[])
        expect(groups[name].within(node).map((entry) => entry.node.id)).toEqual(
          node.descendantsOfType(GROUPS[name]).map((entry) => entry.id),
        );
    return nodes.length;
  });
  expect(compared).toBeGreaterThan(SOURCE.split("\n").length);
});

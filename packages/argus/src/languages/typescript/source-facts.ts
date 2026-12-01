import type { Node } from "web-tree-sitter";
import { type IndexedNode, type NodeGroup, nodeGroups } from "../../syntax/node-index";
import { expressionLabels } from "./expression-label";
import type { Expression, Use } from "./symbols";
import { ExpressionReader, literal } from "./syntax";

const CALLS = new Set(["call_expression", "new_expression"]);
const IDENTIFIERS = new Set(["identifier", "type_identifier"]);
const SHORTHAND = "shorthand_property_identifier";
const REPORTED = new Set([...CALLS, "member_expression", "subscript_expression"]);
const MAX_SHARED_CHARACTERS = 200;
const NAMING_FIELDS = ["name", "pattern", "parameter"];
const GROUPS = {
  comments: ["comment"],
  strings: ["string", "template_string"],
  assignments: ["assignment_expression", "augmented_assignment_expression", "update_expression", "for_in_statement"],
  uses: [
    "call_expression",
    "new_expression",
    "member_expression",
    "subscript_expression",
    "identifier",
    "type_identifier",
    "nested_type_identifier",
    SHORTHAND,
  ],
} as const;

export type UseFact = {
  readonly nodeId: number;
  readonly expression: Expression;
  readonly unresolved?: string;
  shared?: Use;
};

type Memo<T> = Map<IndexedNode, T>;

export class SourceFacts {
  readonly expressions: ExpressionReader;
  private readonly label: (node: Node) => string;
  private readonly groups: Readonly<Record<keyof typeof GROUPS, NodeGroup>>;
  private readonly useFacts: Memo<UseFact | undefined> = new Map();
  private readonly texts: Memo<string> = new Map();
  private readonly interned = new Map<string, string>();
  private readonly callees: Memo<string> = new Map();
  private readonly literals: Memo<string | undefined> = new Map();

  constructor(
    root: Node,
    private readonly source: string,
  ) {
    this.expressions = new ExpressionReader(source);
    this.groups = nodeGroups(root, GROUPS);
    const calls = this.groups.uses.entries.filter((entry) => CALLS.has(entry.type));
    this.label = expressionLabels(
      source,
      calls.map((entry) => entry.node),
    );
  }

  get assignments(): readonly Node[] {
    return this.groups.assignments.entries.map((entry) => entry.node);
  }

  comments(node: Node): string[] {
    return this.groups.comments.within(node).map((entry) => this.text(entry));
  }

  references(node: Node): string[] {
    const names = new Set<string>();
    for (const entry of this.groups.uses.within(node)) if (IDENTIFIERS.has(entry.type)) names.add(this.text(entry));
    return [...names];
  }

  calls(node: Node): string[] {
    const calls: string[] = [];
    for (const entry of this.groups.uses.within(node)) if (CALLS.has(entry.type)) calls.push(this.callee(entry));
    return calls;
  }

  strings(node: Node): string[] {
    const strings: string[] = [];
    for (const entry of this.groups.strings.within(node)) {
      const value = this.literal(entry);
      if (value !== undefined) strings.push(value);
    }
    return strings;
  }

  uses(node: Node): readonly UseFact[] {
    const facts: UseFact[] = [];
    for (const entry of this.groups.uses.within(node)) {
      if (!this.useFacts.has(entry)) this.useFacts.set(entry, this.readUse(entry));
      const fact = this.useFacts.get(entry);
      if (fact) facts.push(fact);
    }
    return facts;
  }

  private readUse(entry: IndexedNode): UseFact | undefined {
    const { node, type } = entry;
    const parent = node.parent;
    if (
      parent &&
      IDENTIFIERS.has(type) &&
      NAMING_FIELDS.some((field) => parent.childForFieldName(field)?.id === node.id)
    )
      return undefined;
    if (parent?.type === "import_statement") return undefined;
    return {
      nodeId: node.id,
      expression: type === SHORTHAND ? this.expressions.name(this.text(entry)) : this.expressions.read(node),
      unresolved: REPORTED.has(type) ? this.shared(this.label(node)) : undefined,
    };
  }

  private text(entry: IndexedNode): string {
    let text = this.texts.get(entry);
    if (text === undefined) {
      text = this.shared(this.source.slice(entry.start, entry.end));
      this.texts.set(entry, text);
    }
    return text;
  }

  private shared(text: string): string {
    if (text.length > MAX_SHARED_CHARACTERS) return text;
    const known = this.interned.get(text);
    if (known !== undefined) return known;
    this.interned.set(text, text);
    return text;
  }

  private callee(entry: IndexedNode): string {
    let callee = this.callees.get(entry);
    if (callee === undefined) {
      const node = entry.node.childForFieldName("function") ?? entry.node.childForFieldName("constructor");
      callee = node ? this.shared(this.source.slice(node.startIndex, node.endIndex)) : "<dynamic>";
      this.callees.set(entry, callee);
    }
    return callee;
  }

  private literal(entry: IndexedNode): string | undefined {
    if (!this.literals.has(entry)) this.literals.set(entry, literal(entry.node));
    return this.literals.get(entry);
  }
}

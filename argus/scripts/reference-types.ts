export type SourceTarget = {
  id: string;
  group: string;
  path: string;
  owner: string;
  name: string;
  line: number;
  endLine: number;
  source: string;
  comments: string;
  leadingComments?: string;
  declarations: string[];
  references: string[];
  calls: string[];
  documentation?: string;
  strings?: string[];
};
export type SourceFile = {
  adapterId: string;
  language: string;
  path: string;
  source: string;
  references: string[];
  targets: SourceTarget[];
};
export type Project = { files: ReadonlyMap<string, SourceFile> };

export type ReferenceOptions = { depth?: number; fixtures?: boolean; sourceBytes?: number };
type ReferenceSelection = {
  source: string;
  related: ReadonlyMap<string, string>;
  unresolved?: readonly { path: string; expressions: readonly string[] }[];
  scope?: string;
};
type LiteralEvidence = {
  source: string;
  strings: ReadonlySet<string>;
  related: readonly { path: string; source: string }[];
};
export type SourceCapabilities = {
  references?: {
    select(target: SourceTarget, options: ReferenceOptions): ReferenceSelection | undefined;
    usages(target: SourceTarget): readonly SourceTarget[];
  };
  literalUsages?: (literal: string) => readonly { target: SourceTarget; evidence(): LiteralEvidence }[];
  declarations?: (path: string) => string | undefined;
};

export type Expression =
  | { kind: "name"; name: string; typePosition?: boolean }
  | { kind: "member"; receiver: Expression; name: string }
  | { kind: "call" | "new"; callee: Expression }
  | { kind: "unknown" };
export type Binding = {
  name: string;
  scope: Scope;
  evaluationScope?: Scope;
  unit?: Unit;
  value?: Expression;
  type?: Expression;
  imported?: { module: string; name: string };
  reassigned?: boolean;
  reserved?: boolean;
  member?: boolean;
  overloadSignature?: boolean;
  typeParameter?: boolean;
};
export type Scope = {
  name: string;
  parent?: Scope;
  owner?: Unit;
  bindings: Map<string, Binding[]>;
  thisBoundary?: boolean;
  thisOwner?: Unit;
  declarationBoundary?: boolean;
};
export type Use = { expression: Expression; scope: Scope; unresolved?: string };
export type Unit = {
  id: string;
  name: string;
  kind: string;
  scope: Scope;
  members?: Scope;
  source: string;
  header: string;
  documentation: string;
  line: number;
  endLine: number;
  start: number;
  end: number;
  uses: Use[];
  bases: Expression[];
  returnType?: Expression;
  returnScope?: Scope;
  target?: SourceTarget;
  role?: unknown;
};
export type ModuleSymbols = {
  scope: Scope;
  units: Unit[];
  execution?: Unit;
  exports: { name: string; local?: string; module?: string; imported?: string; unit?: Unit }[];
  stars: { module: string; unit: Unit }[];
};

type Place = { row: number; column: number };
export type Node = {
  id: number;
  type: string;
  isNamed: boolean;
  isMissing: boolean;
  hasError: boolean;
  isError: boolean;
  isExtra: boolean;
  startIndex: number;
  endIndex: number;
  startPosition: Place;
  endPosition: Place;
  children: Node[];
  namedChildren: Node[];
  namedChildCount: number;
  childForFieldName(name: string): Node | null;
  fieldNameForChild(index: number): string | null;
};
export type Language = { fields: (string | null)[] };
export type TreeParser = { parse(text: string): { rootNode: Node; delete(): void } | null; delete(): void };

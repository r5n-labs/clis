import { eachSource, fileFields } from "./reference-formats";
import { loadSource, type Query } from "./reference-kit";

type Expression = {
  kind: string;
  name?: string;
  position?: number;
  path?: string;
  text?: string;
  receiver?: Expression;
  callee?: Expression;
  arguments?: Expression[];
};
type Binding = {
  name: string;
  value: Expression;
  typed: boolean;
  initialiser?: Expression;
  scope?: { start: number; end: number; available: number };
};
type Method = {
  name: string;
  bindings: Binding[];
  operations: Expression[];
  uses: Expression[];
  returnType?: Expression;
};
type ScriptClass = {
  owner: string;
  globalName?: string;
  base?: Expression;
  declarations: { source: string; binding?: string; uses: string[] }[];
  bindings: Binding[];
  operations: Expression[];
  methods: Method[];
};

function expressionFields(expression: Expression | undefined): unknown {
  if (!expression) return null;
  switch (expression.kind) {
    case "name":
      return ["name", expression.name, expression.position];
    case "path":
      return ["path", expression.path];
    case "member":
      return ["member", expressionFields(expression.receiver), expression.name];
    case "call":
      return ["call", expressionFields(expression.callee), (expression.arguments ?? []).map(expressionFields)];
    case "value":
      return ["value", expression.text ?? null];
    default:
      return [expression.kind];
  }
}

const bindingFields = ({ name, value, typed, initialiser, scope }: Binding) => [
  name,
  expressionFields(value),
  typed,
  expressionFields(initialiser),
  scope ? [scope.start, scope.end, scope.available] : null,
];
const methodFields = ({ name, bindings, operations, uses, returnType }: Method) => [
  name,
  bindings.map(bindingFields),
  operations.map(expressionFields),
  uses.map(expressionFields),
  expressionFields(returnType),
];
const classFields = (entry: ScriptClass) => [
  entry.owner,
  entry.globalName ?? null,
  expressionFields(entry.base),
  entry.declarations.map(({ source, binding, uses }) => [source, binding ?? null, uses]),
  entry.bindings.map(bindingFields),
  entry.operations.map(expressionFields),
  entry.methods.map(methodFields),
];

export const scriptQueries: Record<string, Query> = {
  "script-files": async () => {
    const { GDScriptAdapter } = await loadSource("languages/gdscript/GDScriptAdapter.ts");
    const adapter = new GDScriptAdapter();
    return eachSource(async (path, text) => {
      const file = await adapter.parse(path, text);
      const symbols: ScriptClass[] = adapter.parsedSymbols.get(file);
      return [fileFields(file), symbols.map(classFields)];
    });
  },
};

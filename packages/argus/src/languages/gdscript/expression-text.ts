import type { SourceExpression } from "./symbols";

export function describeExpression(expression: SourceExpression): string {
  switch (expression.kind) {
    case "name":
      return expression.name;
    case "path":
      return expression.path;
    case "unknown":
      return "Unresolved expression or dynamic receiver";
    case "value":
      return "Value with no statically resolved script type";
    case "member":
      return `${describeExpression(expression.receiver)}.${expression.name}`;
    case "call":
      return `${describeExpression(expression.callee)}()`;
  }
}

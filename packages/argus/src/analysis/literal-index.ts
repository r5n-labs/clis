import type { SourceTarget } from "../domain/source-target";
import type { LiteralUsage } from "./contracts";

export function targetLiteralUsages(
  targets: () => readonly SourceTarget[],
): (literal: string) => readonly LiteralUsage[] {
  let index: ReadonlyMap<string, readonly LiteralUsage[]> | undefined;
  return (literal) => {
    index ??= literalIndex(targets());
    return index.get(literal) ?? [];
  };
}

function literalIndex(targets: readonly SourceTarget[]): ReadonlyMap<string, readonly LiteralUsage[]> {
  const index = new Map<string, LiteralUsage[]>();
  for (const target of targets) {
    const strings: ReadonlySet<string> = new Set(target.strings);
    const usage: LiteralUsage = { target, evidence: () => ({ source: target.source, strings, related: [] }) };
    for (const literal of strings) {
      const usages = index.get(literal);
      if (usages) usages.push(usage);
      else index.set(literal, [usage]);
    }
  }
  return index;
}

import { eachCase, input, inputs, loadSource, type Query } from "./reference-kit";

type LiteralTarget = readonly [names: readonly [id: string, group: string, source: string], strings: string[] | null];
type LiteralFile = readonly [adapter: string, targets: readonly LiteralTarget[]];

export const typescriptQueries: Record<string, Query> = {
  "literal-usages": async () => {
    const { targetLiteralUsages } = await loadSource("analysis/literal-index.ts");
    const targets = (input(0) as LiteralFile[])
      .filter(([adapter]) => adapter === inputs[1])
      .flatMap(([, entries]) => entries)
      .map(([[id, group, source], strings]) => ({ id, group, source, strings: strings ?? undefined }))
      .filter((target) => target.group === "methods");
    const usages = targetLiteralUsages(() => targets);
    return eachCase(input(2) as string[], (literal) =>
      usages(literal).map((usage: { target: { id: string }; evidence(): Record<string, Iterable<string>> }) => {
        const { source, strings, related } = usage.evidence();
        return [usage.target.id, source, [...(strings ?? [])], related];
      }),
    );
  },
};

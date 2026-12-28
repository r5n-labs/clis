import { inputLines, loadSource, type Query } from "./reference-kit";

type Step = [name: string, ...args: never[]];
type Ask = (...args: never[]) => unknown;
type Pair = [first: string, second: string];
type Ranked = { id: string; score: number };

async function asks(): Promise<Record<string, Ask>> {
  const { rankBm25, tokenize } = await loadSource("domain/bm25.ts");
  const { contentTerms } = await loadSource("domain/content-terms.ts");
  const { entryDifferences, sameScope } = await loadSource("domain/entry-differences.ts");
  const { filterEntries, scopesOverlap } = await loadSource("domain/entry-filter.ts");
  const { globsMayOverlap, scopeSpecificity } = await loadSource("domain/scope-overlap.ts");
  const { similarity } = await loadSource("domain/similarity.ts");
  const ranked = (query: string, documents: Pair[]): Ranked[] =>
    rankBm25(
      query,
      documents.map(([id, text]) => ({ id, text })),
    );
  return {
    contentTerms,
    entryDifferences: (entries: [string, string[]][]) =>
      entryDifferences(entries.map(([text, scope]) => ({ scope, text }))),
    filterEntries: (entries, filter, files) => filterEntries(entries, filter, files).map(({ id }: Ranked) => id),
    globsMayOverlap,
    rankBm25: (query, documents) => ranked(query, documents).map(({ id, score }) => [id, score]),
    sameScope,
    scopeSpecificity,
    scopesOverlap,
    similarity,
    tokenize,
  };
}

export const searchQueries: Record<string, Query> = {
  search: async () => {
    const known = await asks();
    return inputLines(([name, ...args]: Step) => {
      const ask = known[name];
      if (!ask) throw new Error(`Unknown step ${name}`);
      return JSON.stringify(ask(...args));
    });
  },
};

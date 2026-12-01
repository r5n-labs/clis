import { compareStrings } from "./compare";

export type RankDocument = { id: string; text: string };

export type RankedDocument = { id: string; score: number };

const TERM_SATURATION = 1.2;
const LENGTH_NORMALISATION = 0.75;
const IDF_SMOOTHING = 0.5;
const PRESENTATION_MARKS = /[\p{Variation_Selector}\p{Me}]/gu;
const TOKEN = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;

type IndexedDocument = { id: string; frequencies: Map<string, number>; length: number };

export function tokenize(text: string): string[] {
  return text.normalize("NFC").toLowerCase().replace(PRESENTATION_MARKS, "").match(TOKEN) ?? [];
}

export function rankBm25(query: string, documents: readonly RankDocument[]): RankedDocument[] {
  const terms = [...new Set(tokenize(query))].sort(compareStrings);
  const indexed = documents.map(indexDocument);
  const totalLength = indexed.reduce((sum, document) => sum + document.length, 0);
  const averageLength = indexed.length === 0 ? 0 : totalLength / indexed.length;
  const weights = new Map(terms.map((term) => [term, inverseDocumentFrequency(term, indexed)]));

  return indexed
    .map((document) => ({ id: document.id, score: score(document, terms, weights, averageLength) }))
    .sort((left, right) => right.score - left.score || compareStrings(left.id, right.id));
}

function indexDocument(document: RankDocument): IndexedDocument {
  const tokens = tokenize(document.text);
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  return { frequencies, id: document.id, length: tokens.length };
}

function inverseDocumentFrequency(term: string, documents: readonly IndexedDocument[]): number {
  const containing = documents.filter((document) => document.frequencies.has(term)).length;
  return Math.log(1 + (documents.length - containing + IDF_SMOOTHING) / (containing + IDF_SMOOTHING));
}

function score(
  document: IndexedDocument,
  terms: readonly string[],
  weights: ReadonlyMap<string, number>,
  averageLength: number,
): number {
  const relativeLength = averageLength === 0 ? 1 : document.length / averageLength;
  const lengthFactor = TERM_SATURATION * (1 - LENGTH_NORMALISATION + LENGTH_NORMALISATION * relativeLength);
  return terms.reduce((sum, term) => {
    const frequency = document.frequencies.get(term) ?? 0;
    const weight = weights.get(term) ?? 0;
    return sum + (weight * frequency * (TERM_SATURATION + 1)) / (frequency + lengthFactor);
  }, 0);
}

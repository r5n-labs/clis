import { compareStrings } from "./compare";
import type { KnowledgeEntry } from "./types";

export type EntryDifference = "negation" | "numbers" | "scope";

type Compared = Pick<KnowledgeEntry, "text" | "scope">;

const DIFFERENCE_ORDER: readonly EntryDifference[] = ["negation", "numbers", "scope"];
const NOT = "not";
const CANNOT = "cannot";
const NEGATION_WORDS: ReadonlySet<string> = new Set([NOT, "no", "never", "nor", "none", "without", "avoid"]);
const CONTRACTED_NEGATION = "n't";
const TYPOGRAPHIC_APOSTROPHES = /[‘’ʼ]/g;
const APOSTROPHE = "'";
const EDGE_APOSTROPHES = /^'+|'+$/g;
const WORD_SEPARATORS = /[^\p{L}\p{N}']+/u;
const NUMBERS = /\d+(?:[.,:]\d+)*/g;
const KEY_SEPARATOR = "\0";

const READERS: Readonly<Record<EntryDifference, (entry: Compared) => string>> = {
  negation: (entry) => negationWords(foldedText(entry.text)).join(KEY_SEPARATOR),
  numbers: (entry) => (foldedText(entry.text).match(NUMBERS) ?? []).join(KEY_SEPARATOR),
  scope: (entry) => scopeKey(entry.scope),
};

export function entryDifferences(entries: readonly Compared[]): EntryDifference[] {
  return DIFFERENCE_ORDER.filter((difference) => new Set(entries.map(READERS[difference])).size > 1);
}

export function sameScope(left: readonly string[], right: readonly string[]): boolean {
  return scopeKey(left) === scopeKey(right);
}

function scopeKey(scope: readonly string[]): string {
  return [...new Set(scope)].sort(compareStrings).join(KEY_SEPARATOR);
}

function foldedText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(TYPOGRAPHIC_APOSTROPHES, APOSTROPHE);
}

function negationWords(text: string): string[] {
  return text
    .split(WORD_SEPARATORS)
    .map((word) => negationOf(word.replace(EDGE_APOSTROPHES, "")))
    .filter((word) => word !== null)
    .sort(compareStrings);
}

function negationOf(word: string): string | null {
  if (word === CANNOT || word.endsWith(CONTRACTED_NEGATION)) return NOT;
  return NEGATION_WORDS.has(word) ? word : null;
}

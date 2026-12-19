import { tokenize } from "./bm25";
import { compareStrings } from "./compare";

export const CONTENT_TERM_MIN_LENGTH = 3;

const STOP_WORDS: ReadonlySet<string> = new Set(
  [
    "the and for are but not you all any can had has have her his its our out was were who why how what when where",
    "which while with without from into onto than then them they this that these those there their will would should",
    "could does did done been being also just only very more most such some each other over under about above after",
    "before again here your yours ours use used uses using via per must may might shall ought both either neither nor",
    "own same too off down upon until because between through during against among whom whose she him himself herself",
    "itself themselves yourself myself ourselves yet don doesn didn isn aren wasn weren won wouldn shouldn couldn hasn",
    "haven hadn mustn needn shan ain",
  ]
    .join(" ")
    .split(" "),
);

export function contentTerms(text: string): string[] {
  const terms = tokenize(text).filter(
    (token) => [...token].length >= CONTENT_TERM_MIN_LENGTH && !STOP_WORDS.has(token),
  );
  return [...new Set(terms)].sort(compareStrings);
}

import type { Pattern } from "./pattern-list";
import { pick, type Random } from "./pattern-texts";

const PLAIN = [..."aabbcAB019_ -.,:/=\"'é😀ß", "\\n", "\\t", "\\.", "\\x41", "\\u00e9", "\\0", "\\cJ", "\\/"];
const CLASSES = [
  ..."\\w \\W \\d \\D \\s \\S . [ab] [^ab] [a-c0-9] [^\\s,] [\\w-] [-a] [] [^] [\\d\\-x] [^\\W_]".split(" "),
  "[😀-😂]",
  "[^\\u0000-\\u001f]",
  "[\\b\\t ]",
];
const WHOLE_ONLY = ["\\p{L}", "\\P{L}", "\\u{1F600}", "[\\p{N}\\u{1F600}-\\u{1F602}]", "[^\\p{L}\\s]", "\\p{Me}"];
const PLACES = ["^", "$", "\\b", "\\B"];
const REPEATS = ["*", "+", "?", "{2}", "{1,3}", "{0,2}", "{2,}", "*?", "+?", "??", "{1,2}?", "{0}", "{2}?"];
const BROKEN = [
  "(",
  ")",
  "[",
  "*",
  "a**",
  "(?<n",
  "(?<1>a)",
  "[b-a]",
  "a{3,1}",
  "\\",
  "(?=a",
  "(?<=a)*",
  "^*",
  "\\p{",
  "{1}",
  "(?x)",
  "\\u{110000}",
  "\\8",
  "\\k<n>",
  "]",
  "}",
  "{",
  "\\-",
  "\\c1",
  "\\x4",
  "\\u12",
  "\\_",
];
const FLAGS = ["", "", "g", "g", "i", "gi", "m", "gm", "s", "gs", "u", "gu", "gmu", "su", "y", "gy", "gims", "d"];
const DEEPEST = 3;
const BROKEN_ONCE_IN = 40;

export function madePattern(next: Random): Pattern {
  const flags = pick(next, FLAGS);
  let groups = 0;
  const atom = (depth: number): string => {
    const kind = next(depth >= DEEPEST ? 9 : 16);
    if (next(BROKEN_ONCE_IN) === 0) return pick(next, BROKEN);
    if (kind < 5) return pick(next, PLAIN);
    if (kind < 8) return pick(next, flags.includes("u") ? [...CLASSES, ...WHOLE_ONLY] : CLASSES);
    if (kind === 8) return groups > 0 && next(2) === 0 ? `\\${1 + next(groups)}(?:)` : pick(next, PLACES);
    if (kind < 12) {
      groups += 1;
      const name = next(4) === 0 ? `?<n${groups}>` : "";
      return `(${name}${choice(depth + 1)})`;
    }
    if (kind < 14) return `(?:${choice(depth + 1)})`;
    return `(${pick(next, ["?=", "?!", "?<=", "?<!"])}${choice(depth + 1)})`;
  };
  const part = (depth: number): string => {
    const own = atom(depth);
    const place = PLACES.includes(own) || /^\((?:\?<?[=!])/.test(own) || own.endsWith("(?:)");
    return !place && next(3) === 0 ? own + pick(next, REPEATS) : own;
  };
  const series = (depth: number): string => Array.from({ length: next(4) }, () => part(depth)).join("");
  const choice = (depth: number): string =>
    Array.from({ length: next(3) === 0 ? 2 + next(2) : 1 }, () => series(depth)).join("|");
  return { flags, source: choice(0) || "(?:)" };
}

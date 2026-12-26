import { createHash } from "node:crypto";
import { join } from "node:path";

type Run = { first: number; last: number; step: number; delta: number };
type Range = { first: number; last: number };

const TEXT_FOLDER = join(import.meta.dir, "../src/domain/text");
const CODE_POINTS = 0x110000;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;
const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const HEX_RADIX = 16;
const LINE_WIDTH = 140;
const INDENT = "    ";
const LENGTH_BITS = 5n;
const OFFSET_BITS = 15n;
const CODE_POINT_BITS = 21n;
const RANK_BITS = 8n;
const BASE = "x";
const HIGHEST_MARK = "\u0345";
const DOTTED_CAPITAL_I = "\u0130";
const CLASSES = {
  CASED: "Cased",
  CASE_IGNORABLE: "Case_Ignorable",
  CC: "Cc",
  CF: "Cf",
  DEFAULT_IGNORABLE: "Default_Ignorable_Code_Point",
  L: "L",
  M: "M",
  ME: "Me",
  N: "N",
  VARIATION_SELECTOR: "Variation_Selector",
  Z: "Z",
  ZL: "Zl",
  ZP: "Zp",
  C: "C",
} as const;

export const UNICODE_VERSION = process.versions.unicode ?? "";

const isSurrogate = (code: number) => code >= FIRST_SURROGATE && code <= LAST_SURROGATE;
const isHangul = (code: number) => code >= HANGUL_FIRST && code <= HANGUL_LAST;
const codesOf = (text: string) => [...text].map((character) => character.codePointAt(0) ?? 0);
const hex = (value: number | bigint) => `0x${value.toString(HEX_RADIX).toUpperCase()}`;
const scalars = Array.from({ length: CODE_POINTS }, (_, code) => code).filter((code) => !isSurrogate(code));

function listed(items: readonly string[]): string {
  const lines: string[] = [];
  let line = INDENT;
  for (const item of items) {
    if (line.length + item.length > LINE_WIDTH) {
      lines.push(line.trimEnd());
      line = INDENT;
    }
    line += `${item}, `;
  }
  lines.push(line.trimEnd());
  return lines.join("\n");
}

function table(name: string, doc: string, type: string, items: readonly string[]): string {
  return `/// ${doc}\npriv const ${name}: [${type}; ${items.length}] = [\n${listed(items)}\n]\n`;
}

function placeIn(pool: number[], codes: readonly number[]): number {
  const found = pool.findIndex((_, at) => codes.every((code, index) => pool[at + index] === code));
  if (found !== -1) return found;
  pool.push(...codes);
  return pool.length - codes.length;
}

function decomposed(code: number, form: "NFD" | "NFKD"): number[] | null {
  const character = String.fromCodePoint(code);
  const text = character.normalize(form);
  return text === character || isHangul(code) ? null : codesOf(text);
}

function decompositionTables(): string[] {
  const canonical = new Map<number, number[]>();
  const compatible = new Map<number, number[]>();
  for (const code of scalars) {
    const near = decomposed(code, "NFD");
    const far = decomposed(code, "NFKD");
    if (near) canonical.set(code, near);
    if (far && far.join() !== near?.join()) compatible.set(code, far);
  }
  const pool: number[] = [];
  const places = new Map<string, number>();
  const texts = [...canonical.values(), ...compatible.values()].sort((a, b) => b.length - a.length);
  for (const codes of texts) if (!places.has(codes.join())) places.set(codes.join(), placeIn(pool, codes));
  const entries = (of: Map<number, number[]>) =>
    [...of].map(([code, codes]) => {
      const place = BigInt(places.get(codes.join()) ?? 0);
      return hex((((BigInt(code) << OFFSET_BITS) | place) << LENGTH_BITS) | BigInt(codes.length));
    });
  if (pool.length >= 1 << Number(OFFSET_BITS)) throw new Error("The decompositions need more offset bits");
  return [
    table(
      "CANONICAL_PARTS",
      "Each code point that NFD takes apart, with the place and the length of its parts in `PARTS`.",
      "u64",
      entries(canonical),
    ),
    table(
      "COMPATIBLE_PARTS",
      "Each code point that NFKD takes apart in another way than NFD, in the same form.",
      "u64",
      entries(compatible),
    ),
    table("PARTS", "The code points that others are made of.", "u32", pool.map(hex)),
  ];
}

const comesFirst = (one: string, other: string) =>
  one !== other && `${BASE}${other}${one}`.normalize("NFD") === `${BASE}${one}${other}`;

function markRanks(): Map<number, number> {
  const marks = scalars
    .map((code) => String.fromCodePoint(code))
    .filter((mark) => mark === HIGHEST_MARK || (mark.normalize("NFD") === mark && comesFirst(mark, HIGHEST_MARK)));
  const classes: string[][] = [];
  for (const mark of marks) {
    const at = classes.findIndex(([other = ""]) => !comesFirst(other, mark));
    const found = classes[at];
    if (found === undefined) classes.push([mark]);
    else if (comesFirst(mark, found[0] ?? "")) classes.splice(at, 0, [mark]);
    else found.push(mark);
  }
  return new Map(classes.flatMap((same, at) => same.map((mark) => [mark.codePointAt(0) ?? 0, at + 1] as const)));
}

function markTable(): string {
  const ranks = markRanks();
  const entries: string[] = [];
  for (const { first, last } of rangesOf((code) => ranks.has(code))) {
    for (let start = first; start <= last; ) {
      let end = start;
      while (end < last && ranks.get(end + 1) === ranks.get(start)) end += 1;
      const range = (BigInt(end) << CODE_POINT_BITS) | BigInt(start);
      entries.push(hex((range << RANK_BITS) | BigInt(ranks.get(start) ?? 0)));
      start = end + 1;
    }
  }
  return table(
    "MARK_RANKS",
    "Ranges of marks with their place in the canonical order: last, first and rank.",
    "u64",
    entries,
  );
}

function compositionTable(): string {
  const entries: bigint[] = [];
  for (const code of scalars) {
    const character = String.fromCodePoint(code);
    const parts = [...character.normalize("NFD")];
    if (parts.length < 2 || isHangul(code) || character.normalize("NFC") !== character) continue;
    const [first = 0, ...rest] = codesOf(parts.slice(0, -1).join("").normalize("NFC"));
    const second = codesOf(parts.at(-1) ?? "")[0] ?? 0;
    if (rest.length > 0 || String.fromCodePoint(first, second).normalize("NFC") !== character)
      throw new Error(`${hex(code)} is not made of two code points`);
    entries.push((((BigInt(first) << CODE_POINT_BITS) | BigInt(second)) << CODE_POINT_BITS) | BigInt(code));
  }
  entries.sort((a, b) => (a < b ? -1 : 1));
  return table("COMPOSED", "What NFC makes of two code points: first, second and result.", "u64", entries.map(hex));
}

function rangesOf(has: (code: number) => boolean): Range[] {
  const ranges: Range[] = [];
  for (let code = 0; code < CODE_POINTS; code += 1) {
    if (!has(code)) continue;
    const last = ranges.at(-1);
    if (last?.last === code - 1) last.last = code;
    else ranges.push({ first: code, last: code });
  }
  return ranges;
}

function runsOf(changed: ReadonlyMap<number, number>): Run[] {
  const runs: Run[] = [];
  for (const [code, target] of changed) {
    const delta = target - code;
    const last = runs.at(-1);
    const step = last ? code - last.last : 0;
    const joins = last?.delta === delta && step <= 2 && (last.first === last.last || last.step === step);
    if (last && joins) Object.assign(last, { last: code, step });
    else runs.push({ delta, first: code, last: code, step: 1 });
  }
  return runs;
}

function caseTables(): string[] {
  const lower = new Map<number, number>();
  const upper = new Map<number, number>();
  const longUpper: string[] = [];
  for (const code of scalars) {
    const character = String.fromCodePoint(code);
    const small = codesOf(character.toLowerCase());
    const large = codesOf(character.toUpperCase());
    if (small.length > 1 && character !== DOTTED_CAPITAL_I) throw new Error(`${hex(code)} has a long small letter`);
    if (small.length === 1 && small[0] !== code) lower.set(code, small[0] ?? 0);
    if (large.length === 1 && large[0] !== code) upper.set(code, large[0] ?? 0);
    if (large.length > 1) longUpper.push(`(${[code, ...large, 0].slice(0, 4).map(hex).join(", ")})`);
  }
  const rows = (runs: readonly Run[]) =>
    runs.map(({ delta, first, last, step }) => `(${hex(first)}, ${hex(last)}, ${step}, ${delta})`);
  const doc = (made: string) =>
    `Runs of code points whose ${made} letter lies at the same distance: first, last, step and distance.`;
  return [
    table("LOWER_RUNS", doc("small"), "(u32, u32, u32, i64)", rows(runsOf(lower))),
    table("UPPER_RUNS", doc("capital"), "(u32, u32, u32, i64)", rows(runsOf(upper))),
    table(
      "LONG_CAPITALS",
      "The code points whose capital form is two or three code points, 0 where there is no third.",
      "(u32, u32, u32, u32)",
      longUpper,
    ),
  ];
}

function classTables(): string[] {
  const parts = Object.entries(CLASSES).map(([name, property]) => {
    const pattern = new RegExp(`^\\p{${property}}$`, "u");
    const ranges = rangesOf((code) => pattern.test(String.fromCodePoint(code)));
    const ends = ranges.flatMap(({ first, last }) => [hex(first), hex(last)]);
    return table(`CLASS_${name}`, `The ranges of \`\\p{${property}}\`: first and last in turn.`, "u32", ends);
  });
  const arms = Object.entries(CLASSES).map(
    ([name, property]) => `        "${property}" => .Some(CLASS_${name}.to_vec()),`,
  );
  const lookup = `/// The ranges of the property that JavaScript writes as \`\\p{name}\`, for the properties ari uses.
priv fn class_ranges(name: str) -> Option<Vec<u32>> {
    match name {
${arms.join("\n")}
        _ => .None,
    }
}
`;
  return [...parts, lookup];
}

export const digest = (content: string) => createHash("sha256").update(content).digest("hex");

function source(tables: readonly string[]): string {
  const content = tables.join("\n");
  return `namespace ariadne

// Generated by ariadne/scripts/unicode-tables.ts from Unicode ${UNICODE_VERSION}. Do not edit.
// SHA-256 of what follows: ${digest(content)}

${content}`;
}

export const TABLE_FILES: Record<string, () => string> = {
  "case_tables.blood": () => source(caseTables()),
  "class_tables.blood": () => source(classTables()),
  "composition_tables.blood": () => source([markTable(), compositionTable()]),
  "decomposition_tables.blood": () => source(decompositionTables()),
};

export const tablePath = (name: string) => join(TEXT_FOLDER, name);

if (import.meta.main) for (const [name, make] of Object.entries(TABLE_FILES)) await Bun.write(tablePath(name), make());

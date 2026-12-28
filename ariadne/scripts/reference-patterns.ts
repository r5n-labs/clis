import { createHash } from "node:crypto";
import { madePattern } from "./pattern-grammar";
import { ariPatterns, type Pattern } from "./pattern-list";
import { pick, type Random, random, textsFor } from "./pattern-texts";
import { inputFile, inputs, loadSource, type Query, sourceRoot } from "./reference-kit";

type Places = readonly (number | null)[];

const ESCAPED_CHARACTER = /^\\\\(?:\(\?<escaped>)?\[\\s\\S\]|\|\\\\\(\?<escaped>/;
const TEMPLATE = "[$&|$1|$2|$$]";
const HALF = "half";
const NONE = "none";
const DIGEST_LENGTH = 8;
const UNITS = 0x10000;
const CODE_POINTS = 0x110000;
const BLOCK = 0x1000;
const HEX_RADIX = 16;
const GLOBS = [
  ".ar[h-j]",
  ".ar[!a]",
  ".ar[^a]",
  ".ar[z-a]",
  ".a[r-]i",
  ".ar[-i]",
  ".ar[\\w]",
  ".ar[i\\]",
  ".ar[[:alpha:]]",
  ".ar[ıİ]",
  ".a?i",
  ".*",
  ".ar{i,x}",
  ".a[r😀]?",
  ".ar(i)+|$",
];
const PRINCIPALS = ["*@example.com", "some?ne", "a.b+c@example.com", "!x", "(a|b)[c]^$", "é*"];
const KEY = `ssh-ed25519 ${"A".repeat(68)}`;

async function builtWhileRunning(): Promise<void> {
  const { ariName } = await loadSource("services/hooks/shell-places.ts");
  const { homeShellProblem } = await loadSource("services/hooks/home-guard.ts");
  const { listsPrincipal } = await loadSource("services/decisions/allowed-signers.ts");
  const projects = { governing: async () => [] };
  for (const glob of GLOBS) {
    ariName(glob, true);
    await homeShellProblem(projects, `rm -rf ~/${glob}/x`, process.cwd());
  }
  for (const principal of PRINCIPALS) listsPrincipal(`${principal} ${KEY}`, "someone@example.com");
}

async function listed(): Promise<Pattern[]> {
  const patterns = await ariPatterns(sourceRoot, builtWhileRunning);
  const whole = patterns.filter(({ source }) => ESCAPED_CHARACTER.test(source));
  return [...patterns, ...whole.map(({ flags, source }) => ({ flags: `${flags}u`, source }))];
}

const hex = (text: string) => Buffer.from(text).toString("hex");
const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, DIGEST_LENGTH);
const withFlags = ({ flags, source }: Pattern, more: string) => new RegExp(source, [...new Set(flags + more)].join(""));

function bytePlaces(text: string): Places {
  const places: (number | null)[] = [];
  let bytes = 0;
  for (const character of text) {
    places.push(bytes);
    if (character.length > 1) places.push(null);
    bytes += Buffer.byteLength(character);
  }
  return [...places, bytes];
}

function spansOf(match: RegExpExecArray, places: Places): string | null {
  const spans = (match.indices ?? []).map((span) => {
    if (span === undefined) return "-";
    const [start, end] = span.map((at) => places[at] ?? null);
    return start === null || end === null ? null : `${start}-${end}`;
  });
  return spans.includes(null) ? null : spans.join(",");
}

function found(pattern: Pattern, text: string, places: Places, from: number): string {
  const all = [...text.matchAll(withFlags(pattern, "gd"))].map((match) => spansOf(match, places));
  const once = withFlags(pattern, "gd");
  once.lastIndex = places.indexOf(from);
  const later = once.exec(text);
  if (all.length === 0 && later === null) return NONE;
  const replaced = text.replace(withFlags(pattern, ""), TEMPLATE);
  const called = text.replace(
    withFlags(pattern, ""),
    (whole, first) => `<${typeof first === "number" ? whole : (first ?? "-")}|${whole}>`,
  );
  const parts: (string | undefined)[] = pattern.flags.includes("y") ? [] : text.split(withFlags(pattern, ""));
  return [
    withFlags(pattern, "").test(text),
    all.includes(null) ? HALF : all.join(";"),
    later === null ? NONE : (spansOf(later, places) ?? HALF),
    replaced.isWellFormed() ? digest(replaced) : HALF,
    all.includes(null) ? HALF : digest(called),
    parts.every((part) => part === undefined || part.isWellFormed())
      ? digest(parts.map((part) => (part === undefined ? "-" : `+${part}`)).join("\0"))
      : HALF,
  ].join(" ");
}

function valid({ flags, source }: Pattern): boolean {
  try {
    return new RegExp(source, flags) instanceof RegExp;
  } catch {
    return false;
  }
}

function cases(patterns: readonly Pattern[], next: Random, count: number): string {
  const lines: string[] = [];
  for (const pattern of patterns) {
    const shown = `/${JSON.stringify(pattern.source)}/${pattern.flags}`;
    if (!valid(pattern)) {
      lines.push(`${shown} invalid`);
      continue;
    }
    lines.push(shown);
    for (const text of textsFor(next, pattern, count)) {
      const places = bytePlaces(text);
      const from = pick(
        next,
        places.filter((place) => place !== null),
      );
      lines.push(`${from} ${hex(text)} ${found(pattern, text, places, from)}`);
    }
  }
  return lines.join("\n");
}

const scalars = (first: number, end: number) =>
  Array.from({ length: end - first }, (_, index) => String.fromCodePoint(first + index)).filter((text) =>
    text.isWellFormed(),
  );

function folds(): string {
  const units = scalars(0, UNITS);
  const cased = units.filter((unit) => unit.toUpperCase() !== unit || unit.toLowerCase() !== unit).join("");
  const lines: string[] = [];
  for (let start = 0; start < UNITS; start += BLOCK) {
    const found = scalars(start, start + BLOCK).map((unit) => {
      const code = unit.charCodeAt(0).toString(HEX_RADIX).padStart(4, "0");
      const alike = `${unit}${cased}`.match(new RegExp(`\\u${code}`, "gi")) ?? [];
      return [...new Set(alike)].sort().join("");
    });
    lines.push(`${start.toString(HEX_RADIX)} ${digest(found.join("\n"))}`);
  }
  return lines.join("\n");
}

function classes(patterns: readonly Pattern[]): string {
  const low = scalars(0, UNITS).join("");
  const high = scalars(UNITS, CODE_POINTS).join("");
  return patterns
    .flatMap((pattern) =>
      (pattern.flags.includes("u") ? [low, high] : [low]).map((text) => {
        const places = bytePlaces(text);
        const spans = [...text.matchAll(withFlags(pattern, "gd"))].map((match) => spansOf(match, places));
        return `/${pattern.source}/${pattern.flags} ${spans.length} ${digest(spans.join(";"))}`;
      }),
    )
    .join("\n");
}

const rows = (index: number): string[][] => JSON.parse(inputFile(index));
const given = (index: number): Pattern[] => rows(index).map(([source = "", flags = ""]) => ({ flags, source }));
const seeded = () => random(Number(inputs[0]));
const count = () => Number(inputs[1]);

export const patternQueries: Record<string, Query> = {
  "pattern-ari": async () => cases(await listed(), seeded(), count()),
  "pattern-classes": () => classes(given(0)),
  "pattern-folds": folds,
  "pattern-given": () => cases(given(2), seeded(), count()),
  "pattern-long": () =>
    rows(0)
      .map(([source = "", flags = "", unit = "", count = "", tail = ""]) => {
        const text = unit.repeat(Number(count)) + tail;
        const places = bytePlaces(text);
        return [...text.matchAll(withFlags({ flags, source }, "gd"))].map((match) => spansOf(match, places)).join(";");
      })
      .join("\n"),
  "pattern-made": () => {
    const next = seeded();
    const patterns = Array.from({ length: Number(inputs[2]) }, () => madePattern(next));
    return cases(patterns, next, count());
  },
  "pattern-validity": () =>
    given(0)
      .map((pattern) => (valid(pattern) ? "valid" : "invalid"))
      .join("\n"),
  "pattern-templates": () =>
    rows(0)
      .map(([source = "", flags = "", text = "", template = ""]) => {
        const replaced = text.replace(new RegExp(source, flags), template);
        return JSON.stringify(replaced.isWellFormed() ? replaced : HALF);
      })
      .join("\n"),
};

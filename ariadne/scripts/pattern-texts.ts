import type { Pattern } from "./pattern-list";

export type Random = (limit: number) => number;

const ASCII = Array.from({ length: 128 }, (_, code) => String.fromCodePoint(code));
const TELLING = [
  ..."éÉßẞſKİıσςΣǅ",
  ..."\u0085\u00a0\u1680\u2003\u2028\u2029\u3000\ufeff\u200b\u200d\u2060\u202e",
  ..."\u0301\u0345\ufe0f\u00ad٣０Ａª中\ue000\uffff\ufffd“”’‘–…",
  ..."😀𝒜𝟘\u{e0001}\u{e0100}\u{10d83d}\u{10ffff}",
];
const POOL = [...ASCII, ...TELLING];
const WORDS = [
  "ari approve --accept 0123ABCD",
  "git commit -m 'fix: x' && rm -rf .ari/tasks",
  'echo "$HOME/.ari" > /tmp/a; cat <<EOF',
  "sed -n '1,5p' src/a.ts",
  "path/to/file.test.ts:12:4",
  "~/Projects/app/node_modules/",
  "https://example.com/a/b?c=d#e",
  "someone@example.com",
  "10.0.0.12",
  "+48 600 000 000",
  "2026-01-02T03:04:05.678Z",
  "0123456789abcdef0123456789abcdef01234567",
  "api_key = example-value-0000000000",
  "- [x] AC-1: done",
  "```ts",
  "## Heading ##",
  "key: value # comment",
  "| a | b |",
  "error: 3 failed, 2 passed",
  "camelCaseName PascalCase snake_case",
  "don't can’t won't never not",
  "<!-- note -->",
  "\u001b[31mred\u001b[0m",
  "a\tb\r\nc\n\nd",
  "@@ -1,2 +3,4 @@",
  "diff --git a/x b/y",
  "$(cat $X) `id`",
  "C:\\Users\\name",
  "docker run -it --rm image:latest",
  "ssh-ed25519 AAAA",
];
const MOST_REPEATS = 4;
const DEEPEST = 12;
const LONGEST = 200;
const EDITS = 6;
const KINDS = 10;
const LONGEST_NOISE = 12;
const GROWTH = 0x6d2b79f5;
const MIX = 61;

export function random(seed: number): Random {
  let state = seed >>> 0;
  return (limit) => {
    state = (state + GROWTH) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | MIX);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };
}

export const pick = <T>(next: Random, items: readonly T[]): T => items[next(items.length)] as T;

const atoms = new Map<string, readonly string[]>();

function charactersOf(atom: string, flags: string): readonly string[] {
  const key = `${flags}/${atom}`;
  const known = atoms.get(key);
  if (known) return known;
  const pattern = new RegExp(`^(?:${atom})$`, flags.replace(/[gyd]/g, ""));
  const own = [...atom].flatMap((sign) => [sign, sign.toUpperCase(), sign.toLowerCase()]);
  const found = [...new Set([...POOL, ...own])].filter((character) => pattern.test(character));
  atoms.set(key, found);
  return found;
}

function classEnd(source: string, start: number): number {
  let index = start + 1;
  while (source[index] !== "]") index += source[index] === "\\" ? 2 : 1;
  return index + 1;
}

const ESCAPE = /\\(?:u\{[\dA-Fa-f]+\}|u[\dA-Fa-f]{4}|x[\dA-Fa-f]{2}|c[A-Za-z]|[pP]\{\w+\}|k<\w+>|[1-9]\d*|[\s\S])/y;
const REPEAT = /(?:[*+?]|\{(\d+)(,?)(\d*)\})\??/y;
const OPENING = /\((?:\?(?:[:=!]|<[=!]|<(\w+)>))?/y;

type Maker = () => string;

export function textMaker(next: Random, { flags, source }: Pattern): Maker {
  const groups: string[] = [];
  const names = new Map<string, number>();
  let index = 0;
  const take = (pattern: RegExp): RegExpExecArray => {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw new Error(`Cannot read /${source}/ at ${index}`);
    index += match[0].length;
    return match;
  };
  const one = (atom: string): Maker => {
    const choices = charactersOf(atom, flags);
    return () => (choices.length === 0 ? "" : pick(next, choices));
  };
  const group = (depth: number): Maker => {
    const [opened, name] = take(OPENING);
    const captures = opened === "(" || name !== undefined;
    const number = captures ? groups.push("") : 0;
    if (name !== undefined) names.set(name, number);
    const body = choice(depth + 1);
    index += 1;
    if (opened.endsWith("!")) return () => (next(4) === 0 ? body() : "");
    if (opened.endsWith("=")) return () => (next(2) === 0 ? body() : "");
    return () => {
      const text = depth > DEEPEST ? "" : body();
      if (captures) groups[number - 1] = text;
      return text;
    };
  };
  const escaped = (): Maker => {
    const [text] = take(ESCAPE);
    if (/^\\[bB]$/.test(text)) return () => "";
    if (/^\\[1-9]/.test(text)) return () => groups[Number(text.slice(1)) - 1] ?? "";
    if (text.startsWith("\\k<")) return () => groups[(names.get(text.slice(3, -1)) ?? 0) - 1] ?? "";
    return one(text);
  };
  const item = (depth: number): Maker => {
    const sign = source[index] ?? "";
    if (sign === "(") return group(depth);
    if (sign === "\\") return escaped();
    if (sign === "[") {
      const start = index;
      index = classEnd(source, index);
      return one(source.slice(start, index));
    }
    const character = String.fromCodePoint(source.codePointAt(index) ?? 0);
    index += character.length;
    if (character === "^" || character === "$") return () => (flags.includes("m") && next(3) === 0 ? "\n" : "");
    return character === "." || flags.includes("i") ? one(character) : () => character;
  };
  const repeated = (part: Maker): Maker => {
    REPEAT.lastIndex = index;
    const match = REPEAT.exec(source);
    if (!match) return part;
    index += match[0].length;
    const counted = match[1] !== undefined;
    const least = counted ? Number(match[1]) : Number(match[0].startsWith("+"));
    const open = counted ? match[2] === "," && match[3] === "" : !match[0].startsWith("?");
    const most = counted ? (match[2] === "," ? Number(match[3]) : least) : 1;
    const span = open ? MOST_REPEATS : Math.min(most - least, MOST_REPEATS);
    return () => {
      let text = "";
      for (let left = least + next(span + 1); left > 0 && text.length < LONGEST; left -= 1) text += part();
      return text;
    };
  };
  const series = (depth: number): Maker => {
    const parts: Maker[] = [];
    while (index < source.length && source[index] !== "|" && source[index] !== ")") parts.push(repeated(item(depth)));
    return () => parts.map((part) => part()).join("");
  };
  const choice = (depth: number): Maker => {
    const arms = [series(depth)];
    while (source[index] === "|") {
      index += 1;
      arms.push(series(depth));
    }
    return () => pick(next, arms)();
  };
  return choice(0);
}

function edited(next: Random, text: string, signs: readonly string[]): string {
  const characters = [...text];
  for (let edit = 1 + next(2); edit > 0; edit -= 1) {
    const at = next(characters.length + 1);
    const kind = next(EDITS);
    if (kind === 0) characters.splice(at, 1);
    else if (kind === 1) characters.splice(at, 0, pick(next, POOL));
    else if (kind === 2) characters.splice(at, 1, pick(next, signs));
    else if (kind === 3) characters.splice(at, 0, pick(next, signs), pick(next, signs));
    else if (kind === 4) characters.splice(at, 0, ...characters.slice(at, at + 1 + next(4)));
    else characters.splice(at, 1, (characters[at] ?? "a").toUpperCase());
  }
  return characters.join("");
}

export function textsFor(next: Random, pattern: Pattern, count: number): string[] {
  const own = [...pattern.source].filter((sign) => !"\\()[]?*+".includes(sign));
  const signs = own.length === 0 ? POOL : [...own, ...own.map((sign) => sign.toUpperCase())];
  const made = textMaker(next, pattern);
  const noise = (from: readonly string[]) =>
    Array.from({ length: next(LONGEST_NOISE) }, () => pick(next, from)).join("");
  const text = (): string => {
    const kind = next(KINDS);
    if (kind < 2) return made();
    if (kind < 4) return edited(next, made(), signs);
    if (kind === 4) return `${made()}${pick(next, [" ", "\n", "", ",", "a", "😀"])}${made()}`;
    if (kind === 5) return `${pick(next, POOL)}${made()}${pick(next, POOL)}`;
    if (kind === 6) return `${pick(next, WORDS)}${pick(next, ["", " ", "\n"])}${made()} ${pick(next, WORDS)}`;
    if (kind === 7) return edited(next, pick(next, WORDS), signs);
    return noise(kind === 8 ? signs : POOL);
  };
  return [...new Set(Array.from({ length: count }, () => text().toWellFormed()))];
}

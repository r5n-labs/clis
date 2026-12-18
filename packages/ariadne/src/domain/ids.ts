const FIRST_SUFFIX = 2;
const MAX_SLUG_LENGTH = 64;
const SLUG_SEPARATOR = "-";
const COMBINING_MARKS = /\p{M}+/gu;
const UNDECOMPOSED_LETTERS = /[ßæđðħıłœøþ]/g;
const NON_SLUG_CHARACTERS = /[^a-z0-9]+/;
const TRANSLITERATIONS: Readonly<Record<string, string>> = {
  æ: "ae",
  ð: "d",
  đ: "d",
  ħ: "h",
  ı: "i",
  ł: "l",
  ø: "o",
  œ: "oe",
  ß: "ss",
  þ: "th",
};

export function slugify(text: string, maxWords: number): string {
  if (!Number.isInteger(maxWords) || maxWords <= 0)
    throw new Error(`slugify needs a positive maxWords, got ${maxWords}`);
  const ascii = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .replace(UNDECOMPOSED_LETTERS, (letter) => TRANSLITERATIONS[letter] ?? "");
  const slug = ascii
    .split(NON_SLUG_CHARACTERS)
    .filter((word) => word.length > 0)
    .slice(0, maxWords)
    .join(SLUG_SEPARATOR);
  return capLength(slug);
}

function capLength(slug: string): string {
  if (slug.length <= MAX_SLUG_LENGTH) return slug;
  const boundary = slug.lastIndexOf(SLUG_SEPARATOR, MAX_SLUG_LENGTH);
  return boundary > 0 ? slug.slice(0, boundary) : slug.slice(0, MAX_SLUG_LENGTH);
}

export const INSTRUCTION_IDS: ReadonlySet<string> = new Set(["agents", "claude", "gemini"]);

export function uniqueId(base: string, existing: Iterable<string>): string {
  if (base.length === 0) throw new Error("uniqueId needs a non-empty base");
  const taken = new Set([...existing, ...INSTRUCTION_IDS]);
  if (!taken.has(base)) return base;
  let suffix = FIRST_SUFFIX;
  while (taken.has(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

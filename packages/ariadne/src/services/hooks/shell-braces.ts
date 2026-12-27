const OPEN = "{";
const CLOSE = "}";
const COMMA = ",";
const PARAMETER = "$";
const MAX_WORDS = 64;
const NUMBERS = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/;
const LETTERS = /^([a-zA-Z])\.\.([a-zA-Z])(?:\.\.(-?\d+))?$/;
const DECIMAL_RADIX = 10;

export function braceWords(word: string): string[] {
  return expansions(word, 0) ?? [word];
}

function expansions(word: string, from: number): string[] | null {
  for (let open = word.indexOf(OPEN, from); open !== -1; open = word.indexOf(OPEN, open + 1)) {
    if (word[open - 1] === PARAMETER) continue;
    const close = matching(word, open);
    if (close === -1) continue;
    const parts = choices(word.slice(open + 1, close));
    if (parts === undefined) continue;
    if (parts === null) return null;
    const head = word.slice(0, open);
    const tail = word.slice(close + 1);
    const words: string[] = [];
    for (const part of parts) {
      const expanded = expansions(`${head}${part}${tail}`, open);
      if (expanded === null || words.length + expanded.length > MAX_WORDS) return null;
      words.push(...expanded);
    }
    return words;
  }
  return [word];
}

function matching(word: string, open: number): number {
  let depth = 0;
  for (let index = open; index < word.length; index += 1) {
    if (word[index] === OPEN) depth += 1;
    if (word[index] === CLOSE) depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

function choices(body: string): string[] | null | undefined {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] === OPEN) depth += 1;
    if (body[index] === CLOSE) depth -= 1;
    if (body[index] !== COMMA || depth !== 0) continue;
    parts.push(body.slice(start, index));
    start = index + 1;
  }
  if (parts.length > 0) return [...parts, body.slice(start)];
  return sequence(body);
}

function sequence(body: string): string[] | null | undefined {
  const numbers = NUMBERS.exec(body);
  if (numbers !== null) {
    const [, first = "", last = "", step] = numbers;
    return steps(Number.parseInt(first, DECIMAL_RADIX), Number.parseInt(last, DECIMAL_RADIX), step, String);
  }
  const letters = LETTERS.exec(body);
  if (letters === null) return undefined;
  const [, first = "", last = "", step] = letters;
  return steps(first.charCodeAt(0), last.charCodeAt(0), step, (code) => String.fromCharCode(code));
}

function steps(
  first: number,
  last: number,
  step: string | undefined,
  text: (value: number) => string,
): string[] | null | undefined {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return undefined;
  const size = Math.abs(step === undefined ? 1 : Number.parseInt(step, DECIMAL_RADIX)) || 1;
  const count = Math.floor(Math.abs(last - first) / size) + 1;
  if (count > MAX_WORDS) return null;
  const direction = last >= first ? size : -size;
  return Array.from({ length: count }, (_, position) => text(position === 0 ? first : first + position * direction));
}

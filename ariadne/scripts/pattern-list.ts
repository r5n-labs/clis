import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export interface Pattern {
  readonly flags: string;
  readonly source: string;
}

const ENTRY = "cli.ts";
const VALUE_END = /[\w$)\]}"'`]$/;
const KEYWORD_END = /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|instanceof|yield|await)$/;
const FLAG = /[a-z]/;

export function sourceFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

function closing(text: string, start: number, quote: string): number {
  let index = start;
  while (index < text.length && text[index] !== quote) index += text[index] === "\\" ? 2 : 1;
  return index + 1;
}

function patternEnd(text: string, start: number): number {
  let inClass = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") index += 1;
    else if (character === "[") inClass = true;
    else if (character === "]") inClass = false;
    else if (character === "/" && !inClass) return index;
  }
  throw new Error(`No end of the pattern at ${start}`);
}

export function literalPatterns(text: string): Pattern[] {
  const found: Pattern[] = [];
  const braces: boolean[] = [];
  let before = "";
  let index = 0;
  const template = () => {
    while (index < text.length) {
      if (text[index] === "\\") index += 2;
      else if (text[index] === "`") {
        index += 1;
        before = "`";
        return;
      } else if (text.startsWith("${", index)) {
        index += 2;
        braces.push(true);
        before = "{";
        return;
      } else index += 1;
    }
  };
  while (index < text.length) {
    const character = text[index] ?? "";
    if (text.startsWith("//", index)) {
      const end = text.indexOf("\n", index);
      index = end === -1 ? text.length : end;
    } else if (text.startsWith("/*", index)) index = text.indexOf("*/", index) + 2;
    else if (character === '"' || character === "'") {
      index = closing(text, index + 1, character);
      before = character;
    } else if (character === "`") {
      index += 1;
      template();
    } else if (character === "/" && (!VALUE_END.test(before) || KEYWORD_END.test(before))) {
      const end = patternEnd(text, index + 1);
      let last = end + 1;
      while (FLAG.test(text[last] ?? "")) last += 1;
      found.push({ flags: text.slice(end + 1, last), source: text.slice(index + 1, end) });
      index = last;
      before = ")";
    } else {
      index += 1;
      if (character === "{") braces.push(false);
      if (character === "}" && braces.pop()) template();
      else if (character.trim() !== "") before = /[\w$]/.test(character) ? before + character : character;
      else if (/[\w$]$/.test(before)) before = `${before} `.slice(-12).trimEnd();
    }
  }
  return found;
}

export async function hookedPatterns(work: () => Promise<void> | void): Promise<Pattern[]> {
  const found: Pattern[] = [];
  const real = globalThis.RegExp;
  globalThis.RegExp = new Proxy(real, {
    construct(target, given) {
      const made = Reflect.construct(target, given) as RegExp;
      found.push({ flags: made.flags, source: made.source });
      return made;
    },
  });
  try {
    await work();
  } finally {
    globalThis.RegExp = real;
  }
  return found;
}

export const distinct = (patterns: readonly Pattern[]): Pattern[] => [
  ...new Map(patterns.map((pattern) => [`${pattern.flags}/${pattern.source}`, pattern])).values(),
];

export async function ariPatterns(root: string, calls: () => Promise<void>): Promise<Pattern[]> {
  const files = sourceFiles(root);
  const literals = files.flatMap((file) => literalPatterns(readFileSync(join(root, file), "utf8")));
  const built = await hookedPatterns(async () => {
    for (const file of files) if (file !== ENTRY) await import(join(root, file));
    await calls();
  });
  const own = built.filter(({ source }) => !source.includes("node_modules"));
  return distinct([...literals, ...own]);
}

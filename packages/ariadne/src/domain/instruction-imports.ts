import { normaliseLineEndings } from "./front-matter";
import { closesFence, openingFence } from "./markdown-sections";

const IMPORT = /(?<![A-Za-z0-9])@((?:\\ |[^\s\\])+)/g;
const CODE_SPAN = /(?<![\\`])(`+)(?!`).*?(?<!`)\1(?!`)/g;
const ESCAPED_SPACE = /\\ /g;
const FRAGMENT = /#.*$/;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}>"'*_]+$/;
const ABSOLUTE_OR_HOME = /^[/~]/;
const NUL = "\0";

export function importedPaths(text: string): string[] {
  const prose = proseOf(normaliseLineEndings(text).split("\n"));
  const written = [...prose.matchAll(IMPORT)].flatMap(([, token = ""]) => {
    const path = token.replace(ESCAPED_SPACE, " ");
    const bare = path.replace(FRAGMENT, "");
    return [path, bare, bare.replace(TRAILING_PUNCTUATION, "")];
  });
  return [...new Set(written)].filter((path) => path !== "" && !path.includes(NUL) && !ABSOLUTE_OR_HOME.test(path));
}

function proseOf(lines: readonly string[]): string {
  const prose: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const fence = openingFence(line);
    const end = fence === null ? -1 : lines.findIndex((other, at) => at > index && closesFence(other, fence));
    if (end === -1) prose.push(line.replace(CODE_SPAN, " "));
    else index = end;
  }
  return prose.join("\n");
}

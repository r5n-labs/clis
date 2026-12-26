import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

const PARSER_WORDS = / is not valid YAML \(.*\)/s;

const frontMatter = () => loadSource("domain/front-matter.ts");
const withNumbers = (_key: string, value: unknown) =>
  typeof value === "number" && !Number.isFinite(value) ? `number ${value}` : value;
const shown = (value: unknown) => JSON.parse(JSON.stringify(value, withNumbers));

function parsed(run: () => unknown): string {
  return outcome(() => {
    try {
      return shown(run());
    } catch (error) {
      if (error instanceof RangeError) throw new Error("a value that holds itself");
      throw error instanceof Error ? new Error(error.message.replace(PARSER_WORDS, " is not valid YAML")) : error;
    }
  });
}

export const yamlQueries: Record<string, Query> = {
  "front-matter-parts": async () => {
    const { splitFrontMatter } = await frontMatter();
    return inputLines((text: string) => parsed(() => splitFrontMatter(text)));
  },
  "front-matter-texts": async () => {
    const { joinFrontMatter, splitFrontMatter, yamlList, yamlString } = await frontMatter();
    return inputLines((texts: string[]) => {
      const fields = [`first: ${yamlString(texts[0] ?? "")}`, `all: ${yamlList(texts)}`];
      const written = joinFrontMatter(fields, texts.join("\n"));
      return JSON.stringify([written, splitFrontMatter(written)]);
    });
  },
  "yaml-documents": async () => {
    const { parseYaml } = await frontMatter();
    return inputLines((text: string) => parsed(() => parseYaml(text, "the text")));
  },
};
